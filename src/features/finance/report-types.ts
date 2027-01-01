import type { AccountType, CategoryType, IncomeDeductionKind, IncomeDeductionPayer } from './types';

export const reportPeriods = [
  'this-month',
  'last-3-months',
  'last-6-months',
  'last-12-months',
  'year-to-date',
  'custom',
] as const;

export type ReportPeriod = (typeof reportPeriods)[number];

export const reportGranularities = ['daily', 'weekly', 'monthly'] as const;
export type ReportGranularity = (typeof reportGranularities)[number];

export const reportFlowTypes = ['income', 'expense', 'refund', 'loan-payment'] as const;
export type ReportFlowType = (typeof reportFlowTypes)[number];

export type ReportQueryOptions = {
  period: ReportPeriod;
  from?: Date;
  to?: Date;
  granularity?: ReportGranularity;
  accountIds?: string[];
  categoryIds?: string[];
  types?: ReportFlowType[];
  includeArchived?: boolean;
};

export type ReportMonthlyTotal = {
  month: string;
  incomeMinorUnits: number;
  expenseMinorUnits: number;
  refundMinorUnits: number;
  loanPaymentMinorUnits: number;
  netCashFlowMinorUnits: number;
};

export type ReportTimeBucket = {
  bucket: string;
  label: string;
  incomeMinorUnits: number;
  grossExpenseMinorUnits: number;
  refundMinorUnits: number;
  netExpenseMinorUnits: number;
  loanPaymentMinorUnits: number;
  netCashFlowMinorUnits: number;
  cumulativeNetMinorUnits: number;
};

export type ReportCategoryTotal = {
  categoryId: string;
  categoryName: string;
  color: string;
  amountMinorUnits: number;
  transactionCount: number;
  sharePercent: number;
};

export type ReportSpendingCategoryTotal = ReportCategoryTotal & {
  grossExpenseMinorUnits: number;
  refundMinorUnits: number;
};

export type ReportMerchantTotal = {
  merchantId: string;
  merchantName: string;
  grossExpenseMinorUnits: number;
  refundMinorUnits: number;
  amountMinorUnits: number;
  transactionCount: number;
  sharePercent: number;
};

export type ReportAccountBreakdown = {
  accountId: string;
  accountName: string;
  accountType: AccountType;
  archived: boolean;
  currentBalanceMinorUnits: number;
  incomeMinorUnits: number;
  netExpenseMinorUnits: number;
  loanPaymentMinorUnits: number;
  netFlowMinorUnits: number;
  transactionCount: number;
};

export type ReportWeekdayTotal = {
  dayIndex: number;
  label: string;
  amountMinorUnits: number;
  transactionCount: number;
  averageMinorUnits: number;
};

export type ReportTopTransaction = {
  id: string;
  description: string;
  amountMinorUnits: number;
  transactionDate: string;
  accountId: string;
  accountName: string;
  categoryName: string | null;
};

export type ReportPeriodComparison = {
  previousFrom: string;
  previousThrough: string;
  previousIncomeMinorUnits: number;
  previousNetExpenseMinorUnits: number;
  previousNetCashFlowMinorUnits: number;
  incomeDeltaPercent: number | null;
  expenseDeltaPercent: number | null;
  netCashFlowDeltaPercent: number | null;
};

export type ReportDeductionTotal = {
  label: string;
  kind: IncomeDeductionKind;
  payer: IncomeDeductionPayer;
  amountMinorUnits: number;
  count: number;
};

export type ReportIncomeBreakdown = {
  grossIncomeMinorUnits: number;
  employeeTaxesMinorUnits: number;
  employeeBenefitsMinorUnits: number;
  employeeOtherDeductionsMinorUnits: number;
  employerContributionsMinorUnits: number;
  deductionsByLabel: ReportDeductionTotal[];
};

export type CurrencyReport = {
  currency: string;
  currentBalanceMinorUnits: number;
  incomeMinorUnits: number;
  grossExpenseMinorUnits: number;
  refundMinorUnits: number;
  netExpenseMinorUnits: number;
  loanPaymentMinorUnits: number;
  loanPrincipalMinorUnits: number;
  loanInterestMinorUnits: number;
  netCashFlowMinorUnits: number;
  transactionCount: number;
  savingsRatePercent: number | null;
  averageMonthlySpendMinorUnits: number;
  averageDailySpendMinorUnits: number;
  comparison: ReportPeriodComparison;
  incomeBreakdown: ReportIncomeBreakdown;
  monthly: ReportMonthlyTotal[];
  series: ReportTimeBucket[];
  spendingByCategory: ReportSpendingCategoryTotal[];
  spendingByMerchant: ReportMerchantTotal[];
  incomeByCategory: ReportCategoryTotal[];
  byAccount: ReportAccountBreakdown[];
  weekdaySpending: ReportWeekdayTotal[];
  topExpenses: ReportTopTransaction[];
};

export type ReportFilterAccountOption = {
  id: string;
  name: string;
  type: AccountType;
  currency: string;
  archived: boolean;
};

export type ReportFilterCategoryOption = {
  id: string;
  name: string;
  type: CategoryType;
  color: string;
  archived: boolean;
};

export type FinancialReport = {
  period: ReportPeriod;
  granularity: ReportGranularity;
  from: string;
  through: string;
  generatedAt: string;
  appliedFilters: {
    accountIds: string[];
    categoryIds: string[];
    types: ReportFlowType[];
    includeArchived: boolean;
  };
  availableAccounts: ReportFilterAccountOption[];
  availableCategories: ReportFilterCategoryOption[];
  currencies: CurrencyReport[];
};
