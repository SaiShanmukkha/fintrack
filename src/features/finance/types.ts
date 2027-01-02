export const accountTypes = [
  'checking',
  'savings',
  'cash',
  'credit-card',
  'gift-card',
  'investment',
  'other',
] as const;

export const incomeDeductionKinds = ['tax', 'benefit', 'other'] as const;
export const incomeDeductionPayers = ['employee', 'employer'] as const;
export const transactionFlags = [
  'flagged',
  'needs-review',
  'reconciled',
  'tax-deductible',
  'reimbursable',
  'disputed',
] as const;

export const paymentMethods = [
  'card',
  'apple-pay',
  'google-pay',
  'samsung-pay',
  'zelle',
  'venmo',
  'paypal',
  'cash',
  'direct-deposit',
  'ach',
  'check',
  'wire',
  'other',
] as const;

export type PaymentMethod = (typeof paymentMethods)[number];

export const paymentMethodLabels: Record<PaymentMethod, string> = {
  card: 'Card',
  'apple-pay': 'Apple Pay',
  'google-pay': 'Google Pay',
  'samsung-pay': 'Samsung Pay',
  zelle: 'Zelle',
  venmo: 'Venmo',
  paypal: 'PayPal',
  cash: 'Cash',
  'direct-deposit': 'Direct deposit',
  ach: 'ACH / Bank transfer',
  check: 'Check',
  wire: 'Wire transfer',
  other: 'Other',
};

export const categoryTypes = ['income', 'expense'] as const;

export const categoryIconOptions = [
  { value: 'home', label: 'Home' },
  { value: 'basket', label: 'Groceries' },
  { value: 'utensils', label: 'Dining' },
  { value: 'coffee', label: 'Coffee' },
  { value: 'car', label: 'Car' },
  { value: 'fuel', label: 'Fuel' },
  { value: 'plane', label: 'Travel' },
  { value: 'bolt', label: 'Utilities' },
  { value: 'wifi', label: 'Internet' },
  { value: 'phone', label: 'Phone' },
  { value: 'tv', label: 'Streaming' },
  { value: 'music', label: 'Music' },
  { value: 'gamepad', label: 'Gaming' },
  { value: 'bag', label: 'Shopping' },
  { value: 'shirt', label: 'Clothing' },
  { value: 'gift', label: 'Gifts' },
  { value: 'heart', label: 'Health' },
  { value: 'pill', label: 'Medical' },
  { value: 'dumbbell', label: 'Fitness' },
  { value: 'paw', label: 'Pets' },
  { value: 'baby', label: 'Family' },
  { value: 'book', label: 'Books' },
  { value: 'graduation', label: 'Education' },
  { value: 'wrench', label: 'Repairs' },
  { value: 'shield', label: 'Insurance' },
  { value: 'repeat', label: 'Subscriptions' },
  { value: 'receipt', label: 'Bills' },
  { value: 'briefcase', label: 'Work' },
  { value: 'landmark', label: 'Bank & Tax' },
  { value: 'piggy', label: 'Savings' },
  { value: 'coins', label: 'Cash' },
  { value: 'wallet', label: 'Wallet' },
  { value: 'credit-card', label: 'Card' },
  { value: 'chart', label: 'Investments' },
  { value: 'calendar', label: 'Schedule' },
  { value: 'tag', label: 'Tags' },
  { value: 'sparkle', label: 'Bonus' },
  { value: 'plus', label: 'Income' },
  { value: 'dots', label: 'Other' },
] as const;

export type CategoryIconName = (typeof categoryIconOptions)[number]['value'];
export const categoryIconNames: readonly CategoryIconName[] = categoryIconOptions.map(
  (option) => option.value,
);
export const transactionTypes = [
  'income',
  'expense',
  'transfer',
  'refund',
  'loan-payment',
  'card-payment',
] as const;
export const manualTransactionTypes = ['income', 'expense', 'transfer', 'card-payment'] as const;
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
export type IncomeDeductionKind = (typeof incomeDeductionKinds)[number];
export type IncomeDeductionPayer = (typeof incomeDeductionPayers)[number];
export type TransactionFlag = (typeof transactionFlags)[number];

export type IncomeDeductionInput = {
  label: string;
  kind: IncomeDeductionKind;
  payer: IncomeDeductionPayer;
  amount: string;
};

export type IncomeDeductionRecord = {
  label: string;
  kind: IncomeDeductionKind;
  payer: IncomeDeductionPayer;
  amountMinorUnits: number;
};

export type MerchantRecord = {
  id: string;
  name: string;
  isDefault: boolean;
  archived: boolean;
  recycledAt: string | null;
  transactionCount: number;
  createdAt: string;
  updatedAt: string;
  schemaVersion: 1;
};

export type CreateMerchantInput = {
  name: string;
};

export type UpdateMerchantInput = {
  name?: string;
};

export type DeductionSuggestion = {
  label: string;
  kind: IncomeDeductionKind;
  payer: IncomeDeductionPayer;
};

export type TransactionSplitInput = {
  categoryId: string;
  amount: string;
  note?: string;
};

export type TransactionSplitRecord = {
  categoryId: string;
  categoryName: string;
  amountMinorUnits: number;
  note: string | null;
};

export type BudgetRecord = {
  id: string;
  categoryId: string;
  categoryName: string;
  categoryColor: string;
  currency: string;
  monthlyLimitMinorUnits: number;
  spentMinorUnits: number;
  remainingMinorUnits: number;
  percentUsed: number;
  createdAt: string;
  updatedAt: string;
  schemaVersion: 1;
};

export type CreateBudgetInput = {
  categoryId: string;
  currency: string;
  monthlyLimit: string;
};

export type PaycheckTemplateRecord = {
  id: string;
  name: string;
  accountId: string;
  accountName: string;
  categoryId: string;
  categoryName: string;
  currency: string;
  netAmountMinorUnits: number;
  grossAmountMinorUnits: number | null;
  incomeDeductions: IncomeDeductionRecord[];
  description: string;
  createdAt: string;
  updatedAt: string;
  schemaVersion: 1;
};

export type CreatePaycheckTemplateInput = {
  name: string;
  accountId: string;
  categoryId: string;
  amount: string;
  grossAmount?: string;
  incomeDeductions?: IncomeDeductionInput[];
  description: string;
};

export type CsvImportRowInput = {
  type: 'income' | 'expense';
  accountId: string;
  categoryId: string;
  merchantName?: string;
  amount: string;
  description: string;
  notes?: string;
  flag?: TransactionFlag | null;
  tags?: string[];
  paymentMethod?: PaymentMethod | null;
  transactionDate: Date;
};

export type TimelineMonthStatus = 'open' | 'done';
export type TimelineAlignmentState = 'aligned' | 'gap' | 'missing' | 'in-progress';

export type AccountMonthReconciliationRecord = {
  id: string;
  accountId: string;
  yearMonth: string;
  status: TimelineMonthStatus;
  expectedOpeningMinorUnits: number | null;
  expectedClosingMinorUnits: number | null;
  anchorDateTime: string | null;
  notes: string;
  markedDoneAt: string | null;
  createdAt: string;
  updatedAt: string;
  schemaVersion: 1;
};

export type UpsertMonthReconciliationInput = {
  accountId: string;
  yearMonth: string;
  status: TimelineMonthStatus;
  expectedOpening?: string | null;
  expectedClosing?: string | null;
  anchorDateTime?: string | null;
  notes?: string;
};

export type AccountMonthStatementRecord = {
  id: string;
  accountId: string;
  yearMonth: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  uploadedBy: string;
  createdAt: string;
  schemaVersion: 1;
};

export type TimelineFlaggedItem = {
  id: string;
  description: string;
  amountMinorUnits: number;
  type: TransactionType;
  transactionDate: string;
  flag: TransactionFlag;
  hasNotes: boolean;
};

export type TimelineTransferItem = {
  id: string;
  description: string;
  amountMinorUnits: number;
  direction: 'in' | 'out';
  type: 'transfer' | 'card-payment';
  counterpartyName: string | null;
  transactionDate: string;
};

export type TimelineMonthNode = {
  yearMonth: string;
  label: string;
  fromDate: string;
  toDate: string;
  status: TimelineMonthStatus;
  alignmentState: TimelineAlignmentState;
  transactionCount: number;
  inflowMinorUnits: number;
  outflowMinorUnits: number;
  netChangeMinorUnits: number;
  computedOpeningMinorUnits: number;
  computedClosingMinorUnits: number;
  expectedOpeningMinorUnits: number | null;
  expectedClosingMinorUnits: number | null;
  openingGapMinorUnits: number | null;
  closingGapMinorUnits: number | null;
  matchesNextMonth: boolean;
  flaggedItems: TimelineFlaggedItem[];
  transferItems?: TimelineTransferItem[];
  statements: AccountMonthStatementRecord[];
  anchorDateTime: string | null;
  notes: string;
  markedDoneAt: string | null;
};

export type TimelineOverviewPill = {
  yearMonth: string;
  alignmentState: TimelineAlignmentState;
};

export type AccountTimelineReport = {
  account: AccountRecord;
  months: TimelineMonthNode[];
  overview: TimelineOverviewPill[];
  hasMore: boolean;
  nextBeforeMonth: string | null;
  earliestYearMonth: string;
  earliestLabel: string;
  summary: {
    totalMonths: number;
    doneMonths: number;
    alignedMonths: number;
    gapMonths: number;
    missingMonths: number;
    totalAbsGapMinorUnits: number;
  };
};

export type CsvImportResult = {
  imported: number;
  skippedDuplicates: number;
  errors: Array<{ row: number; error: string }>;
};

export type AccountRecord = {
  id: string;
  name: string;
  institution: string;
  type: AccountType;
  currency: string;
  openingBalanceMinorUnits: number;
  openingBalanceDate?: string | null;
  currentBalanceMinorUnits: number;
  creditLimitMinorUnits: number | null;
  statementClosingDay: number | null;
  paymentDueDay: number | null;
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
  openingBalanceMinorUnits?: number;
  openingBalanceDate?: Date | null;
  creditLimitMinorUnits?: number | null;
  statementClosingDay?: number | null;
  paymentDueDay?: number | null;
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
  recycledAt: string | null;
  transactionCount: number;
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
  openingBalanceDate?: Date | null;
  expectedClosingMinorUnits?: number | null;
  creditLimitMinorUnits?: number | null;
  statementClosingDay?: number | null;
  paymentDueDay?: number | null;
};

export type CreateCategoryInput = {
  name: string;
  type: CategoryType;
  icon: string;
  color: string;
};

export type SuggestionsPayload = {
  institutions: string[];
  merchants: Array<{ id: string; name: string; isDefault: boolean }>;
  deductions: DeductionSuggestion[];
  descriptions: string[];
  tags: string[];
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
  merchantId: string | null;
  merchantName: string | null;
  splits: TransactionSplitRecord[];
  refundOfTransactionId: string | null;
  recurringScheduleId: string | null;
  recurringDueDate: string | null;
  loanId: string | null;
  loanName: string | null;
  principalMinorUnits: number;
  interestMinorUnits: number;
  refundedMinorUnits: number;
  amountMinorUnits: number;
  grossAmountMinorUnits: number | null;
  incomeDeductions: IncomeDeductionRecord[];
  currency: string;
  description: string;
  notes: string;
  flag: TransactionFlag | null;
  tags: string[];
  paymentMethod: PaymentMethod | null;
  transactionDate: string;
  transactionTime: string | null;
  voidedAt: string | null;
  voidReason: string | null;
  createdAt: string;
  updatedAt: string | null;
  receiptCount: number;
  schemaVersion: 1;
};

export type UpdateTransactionInput = {
  description?: string;
  notes?: string;
  flag?: TransactionFlag | null;
  tags?: string[];
  paymentMethod?: PaymentMethod | null;
  transactionDate?: Date;
  categoryId?: string;
  merchantId?: string | null;
  merchantName?: string;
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
  'created' | 'updated' | 'voided' | 'refund_recorded' | 'receipt_added' | 'receipt_removed';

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
  flag?: TransactionFlag | null;
  tags?: string[];
  paymentMethod?: PaymentMethod | null;
  transactionDate: Date;
};

export type CreateTransactionInput = {
  type: ManualTransactionType;
  accountId: string;
  destinationAccountId?: string;
  categoryId?: string;
  merchantId?: string;
  merchantName?: string;
  splits?: TransactionSplitInput[];
  amount: string;
  grossAmount?: string;
  incomeDeductions?: IncomeDeductionInput[];
  description: string;
  notes: string;
  flag?: TransactionFlag | null;
  tags?: string[];
  paymentMethod?: PaymentMethod | null;
  transactionDate: Date;
};

export type NewGiftCardInput = {
  name: string;
  institution: string;
};

export type CreateRefundInput = {
  accountId?: string;
  newGiftCard?: NewGiftCardInput;
  amount: string;
  description: string;
  notes: string;
  flag?: TransactionFlag | null;
  tags?: string[];
  paymentMethod?: PaymentMethod | null;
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
  autoPost?: boolean;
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
  autoPost: boolean;
  createdAt: string;
  updatedAt: string;
  schemaVersion: 1;
};

export type TransactionFilters = {
  query?: string;
  type?: TransactionType;
  accountId?: string;
  categoryId?: string;
  merchantId?: string;
  flag?: TransactionFlag;
  tag?: string;
  paymentMethod?: PaymentMethod;
  from?: Date;
  to?: Date;
  includeVoided?: boolean;
  page?: number;
  pageSize?: number;
};

export const defaultDeductionSuggestions: DeductionSuggestion[] = [
  { label: 'Federal income tax', kind: 'tax', payer: 'employee' },
  { label: 'State income tax', kind: 'tax', payer: 'employee' },
  { label: 'Social Security tax', kind: 'tax', payer: 'employee' },
  { label: 'Medicare tax', kind: 'tax', payer: 'employee' },
  { label: 'Local / city tax', kind: 'tax', payer: 'employee' },
  { label: '401(k) contribution', kind: 'benefit', payer: 'employee' },
  { label: 'Roth 401(k) contribution', kind: 'benefit', payer: 'employee' },
  { label: 'Health insurance', kind: 'benefit', payer: 'employee' },
  { label: 'Dental insurance', kind: 'benefit', payer: 'employee' },
  { label: 'Vision insurance', kind: 'benefit', payer: 'employee' },
  { label: 'HSA contribution', kind: 'benefit', payer: 'employee' },
  { label: 'FSA contribution', kind: 'benefit', payer: 'employee' },
  { label: 'ESPP contribution', kind: 'benefit', payer: 'employee' },
  { label: 'Employer 401(k) match', kind: 'benefit', payer: 'employer' },
  { label: 'Employer health share', kind: 'benefit', payer: 'employer' },
  { label: 'Employer HSA contribution', kind: 'benefit', payer: 'employer' },
];

export const defaultCategories: CreateCategoryInput[] = [
  { name: 'Salary', type: 'income', icon: 'briefcase', color: 'green' },
  { name: 'Bonus', type: 'income', icon: 'sparkle', color: 'green' },
  { name: 'Stock compensation', type: 'income', icon: 'chart', color: 'purple' },
  { name: 'Freelance', type: 'income', icon: 'sparkle', color: 'blue' },
  { name: 'Investments', type: 'income', icon: 'chart', color: 'purple' },
  { name: 'Interest and dividends', type: 'income', icon: 'chart', color: 'blue' },
  { name: 'Refunds and reimbursements', type: 'income', icon: 'receipt', color: 'orange' },
  { name: 'Gifts and support', type: 'income', icon: 'heart', color: 'green' },
  { name: 'Repayments received', type: 'income', icon: 'repeat', color: 'blue' },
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
  { name: 'Gifts and support', type: 'expense', icon: 'heart', color: 'pink' },
  { name: 'Personal lending', type: 'expense', icon: 'repeat', color: 'orange' },
  { name: 'Taxes', type: 'expense', icon: 'receipt', color: 'gray' },
  { name: 'Other expense', type: 'expense', icon: 'dots', color: 'gray' },
];
