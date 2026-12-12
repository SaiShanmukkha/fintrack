export const accountTypes = [
  'checking',
  'savings',
  'cash',
  'credit-card',
  'investment',
  'other',
] as const;

export const categoryTypes = ['income', 'expense'] as const;
export const transactionTypes = [
  'income',
  'expense',
  'transfer',
  'refund',
  'loan-payment',
] as const;
export const manualTransactionTypes = ['income', 'expense', 'transfer'] as const;
export const recurringTypes = ['income', 'expense'] as const;
export const recurringCadences = ['weekly', 'biweekly', 'monthly', 'quarterly', 'yearly'] as const;
export const recurringStatuses = ['active', 'paused'] as const;
export const loanTypes = [
  'mortgage',
  'auto',
  'student',
  'personal',
  'credit-line',
  'other',
] as const;
export const loanInterestMethods = ['fixed-apr', 'manual'] as const;

export type AccountType = (typeof accountTypes)[number];
export type CategoryType = (typeof categoryTypes)[number];
export type TransactionType = (typeof transactionTypes)[number];
export type ManualTransactionType = (typeof manualTransactionTypes)[number];
export type RecurringType = (typeof recurringTypes)[number];
export type RecurringCadence = (typeof recurringCadences)[number];
export type RecurringStatus = (typeof recurringStatuses)[number];
export type LoanType = (typeof loanTypes)[number];
export type LoanInterestMethod = (typeof loanInterestMethods)[number];
export type LoanStatus = 'active' | 'paid-off';

export type AccountRecord = {
  id: string;
  name: string;
  institution: string;
  type: AccountType;
  currency: string;
  openingBalanceMinorUnits: number;
  currentBalanceMinorUnits: number;
  archived: boolean;
  recycledAt: string | null;
  transactionCount: number;
  createdAt: string;
  updatedAt: string;
  schemaVersion: 1;
};

export type UpdateAccountInput = {
  name?: string;
  institution?: string;
  type?: AccountType;
};

export type AccountDetailSummary = {
  account: AccountRecord;
  totalInflowMinorUnits: number;
  totalOutflowMinorUnits: number;
  transactionCount: number;
};

export type CategoryRecord = {
  id: string;
  name: string;
  type: CategoryType;
  icon: string;
  color: string;
  isDefault: boolean;
  archived: boolean;
  createdAt: string;
  updatedAt: string;
  schemaVersion: 1;
};

export type CreateAccountInput = {
  name: string;
  institution: string;
  type: AccountType;
  currency: string;
  openingBalanceMinorUnits: number;
};

export type CreateCategoryInput = {
  name: string;
  type: CategoryType;
  icon: string;
  color: string;
};

export type TransactionRecord = {
  id: string;
  type: TransactionType;
  accountId: string;
  accountName: string;
  destinationAccountId: string | null;
  destinationAccountName: string | null;
  categoryId: string | null;
  categoryName: string | null;
  refundOfTransactionId: string | null;
  recurringScheduleId: string | null;
  recurringDueDate: string | null;
  loanId: string | null;
  loanName: string | null;
  principalMinorUnits: number;
  interestMinorUnits: number;
  refundedMinorUnits: number;
  amountMinorUnits: number;
  currency: string;
  description: string;
  notes: string;
  transactionDate: string;
  createdAt: string;
  updatedAt: string | null;
  receiptCount: number;
  schemaVersion: 1;
};

export type UpdateTransactionInput = {
  description?: string;
  notes?: string;
  transactionDate?: Date;
  categoryId?: string;
};

export type TransactionReceiptRecord = {
  id: string;
  transactionId: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  uploadedBy: string;
  createdAt: string;
};

export type TransactionAuditAction =
  'created' | 'updated' | 'refund_recorded' | 'receipt_added' | 'receipt_removed';

export type TransactionAuditChange = {
  field: string;
  before: string | null;
  after: string | null;
};

export type TransactionAuditEntry = {
  id: string;
  transactionId: string;
  action: TransactionAuditAction;
  actorId: string;
  actorName: string;
  summary: string;
  changes: TransactionAuditChange[];
  createdAt: string;
};

export type TransactionDetailRecord = {
  transaction: TransactionRecord;
  receipts: TransactionReceiptRecord[];
  auditLog: TransactionAuditEntry[];
  refunds: TransactionRecord[];
  receiptStorageConfigured: boolean;
};

export type ProfileSummary = {
  activeAccounts: number;
  archivedAccounts: number;
  recycledAccounts: number;
  activeCategories: number;
  totalTransactions: number;
  activeRecurringSchedules: number;
  activeLoans: number;
  receiptCount: number;
};

export type LoanRecord = {
  id: string;
  name: string;
  lender: string;
  type: LoanType;
  currency: string;
  originalPrincipalMinorUnits: number;
  outstandingPrincipalMinorUnits: number;
  annualRateBasisPoints: number | null;
  termMonths: number | null;
  paymentDayOfMonth: number;
  estimatedMonthlyPaymentMinorUnits: number | null;
  interestMethod: LoanInterestMethod;
  originationDate: string;
  nextPaymentDate: string;
  totalInterestPaidMinorUnits: number;
  status: LoanStatus;
  createdAt: string;
  updatedAt: string;
  schemaVersion: 1;
};

export type CreateLoanInput = {
  name: string;
  lender: string;
  type: LoanType;
  currency: string;
  principal: string;
  annualRatePercent: string;
  termMonths: number | null;
  interestMethod: LoanInterestMethod;
  originationDate: Date;
  firstPaymentDate: Date;
};

export type CreateLoanPaymentInput = {
  accountId: string;
  amount: string;
  interestAmount?: string;
  description: string;
  notes: string;
  transactionDate: Date;
};

export type CreateTransactionInput = {
  type: ManualTransactionType;
  accountId: string;
  destinationAccountId?: string;
  categoryId?: string;
  amount: string;
  description: string;
  notes: string;
  transactionDate: Date;
};

export type CreateRefundInput = {
  accountId: string;
  amount: string;
  description: string;
  notes: string;
  transactionDate: Date;
};

export type CreateRecurringScheduleInput = {
  name: string;
  type: RecurringType;
  accountId: string;
  categoryId: string;
  amount: string;
  cadence: RecurringCadence;
  startDate: Date;
};

export type RecurringScheduleRecord = {
  id: string;
  name: string;
  type: RecurringType;
  accountId: string;
  accountName: string;
  categoryId: string;
  categoryName: string;
  amountMinorUnits: number;
  currency: string;
  cadence: RecurringCadence;
  startDate: string;
  nextDueDate: string;
  lastPaidDate: string | null;
  status: RecurringStatus;
  createdAt: string;
  updatedAt: string;
  schemaVersion: 1;
};

export type TransactionFilters = {
  query?: string;
  type?: TransactionType;
  accountId?: string;
  categoryId?: string;
  from?: Date;
  to?: Date;
  page?: number;
  pageSize?: number;
};

export const defaultCategories: CreateCategoryInput[] = [
  { name: 'Salary', type: 'income', icon: 'briefcase', color: 'green' },
  { name: 'Bonus', type: 'income', icon: 'sparkle', color: 'green' },
  { name: 'Stock compensation', type: 'income', icon: 'chart', color: 'purple' },
  { name: 'Freelance', type: 'income', icon: 'sparkle', color: 'blue' },
  { name: 'Investments', type: 'income', icon: 'chart', color: 'purple' },
  { name: 'Interest and dividends', type: 'income', icon: 'chart', color: 'blue' },
  { name: 'Refunds and reimbursements', type: 'income', icon: 'receipt', color: 'orange' },
  { name: 'Other income', type: 'income', icon: 'plus', color: 'gray' },
  { name: 'Housing', type: 'expense', icon: 'home', color: 'blue' },
  { name: 'Groceries', type: 'expense', icon: 'basket', color: 'green' },
  { name: 'Household supplies', type: 'expense', icon: 'basket', color: 'orange' },
  { name: 'Dining', type: 'expense', icon: 'coffee', color: 'orange' },
  { name: 'Transportation', type: 'expense', icon: 'car', color: 'purple' },
  { name: 'Parking and tolls', type: 'expense', icon: 'car', color: 'gray' },
  { name: 'Utilities', type: 'expense', icon: 'bolt', color: 'yellow' },
  { name: 'Internet', type: 'expense', icon: 'bolt', color: 'blue' },
  { name: 'Laundry', type: 'expense', icon: 'basket', color: 'blue' },
  { name: 'Health', type: 'expense', icon: 'heart', color: 'red' },
  { name: 'Health insurance', type: 'expense', icon: 'heart', color: 'pink' },
  { name: 'Insurance', type: 'expense', icon: 'shield', color: 'blue' },
  { name: 'Retirement contributions', type: 'expense', icon: 'chart', color: 'green' },
  { name: 'Shopping', type: 'expense', icon: 'bag', color: 'pink' },
  { name: 'Personal care', type: 'expense', icon: 'heart', color: 'purple' },
  { name: 'Subscriptions', type: 'expense', icon: 'repeat', color: 'purple' },
  { name: 'Travel', type: 'expense', icon: 'car', color: 'blue' },
  { name: 'Education and certifications', type: 'expense', icon: 'briefcase', color: 'orange' },
  { name: 'Taxes', type: 'expense', icon: 'receipt', color: 'gray' },
  { name: 'Other expense', type: 'expense', icon: 'dots', color: 'gray' },
];
