export const reportPeriods = [
  'this-month',
  'last-3-months',
  'last-12-months',
  'year-to-date',
] as const;

export type ReportPeriod = (typeof reportPeriods)[number];

export type ReportMonthlyTotal = {
  month: string;
  incomeMinorUnits: number;
  expenseMinorUnits: number;
  refundMinorUnits: number;
  loanPaymentMinorUnits: number;
  netCashFlowMinorUnits: number;
};

export type ReportCategoryTotal = {
  categoryId: string;
  categoryName: string;
  amountMinorUnits: number;
};

export type ReportSpendingCategoryTotal = ReportCategoryTotal & {
  grossExpenseMinorUnits: number;
  refundMinorUnits: number;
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
  monthly: ReportMonthlyTotal[];
  spendingByCategory: ReportSpendingCategoryTotal[];
  incomeByCategory: ReportCategoryTotal[];
};

export type FinancialReport = {
  period: ReportPeriod;
  from: string;
  through: string;
  generatedAt: string;
  currencies: CurrencyReport[];
};
