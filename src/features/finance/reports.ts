import 'server-only';

import { ObjectId, type Db, type Document } from 'mongodb';
import { getDatabase } from './mongodb';
import { applyFinanceMigrations } from './migrations';
import { listAccounts, listCategories, listMerchants } from './repository';
import { InputValidationError } from './validation';
import type {
  CurrencyReport,
  FinancialReport,
  ReportAccountBreakdown,
  ReportCategoryTotal,
  ReportDeductionTotal,
  ReportFlowType,
  ReportGranularity,
  ReportMerchantTotal,
  ReportPeriod,
  ReportPeriodComparison,
  ReportQueryOptions,
  ReportSpendingCategoryTotal,
  ReportTimeBucket,
  ReportTopTransaction,
  ReportWeekdayTotal,
} from './report-types';
import { reportFlowTypes, reportGranularities, reportPeriods } from './report-types';
import type {
  AccountRecord,
  CategoryRecord,
  IncomeDeductionKind,
  IncomeDeductionPayer,
  MerchantRecord,
} from './types';

type RawReportTransaction = {
  _id: ObjectId;
  type: ReportFlowType;
  accountId: ObjectId;
  categoryId: ObjectId | null;
  merchantId?: ObjectId | null;
  splits?: Array<{ categoryId: ObjectId; amountMinorUnits: number }> | null;
  amountMinorUnits: number;
  grossAmountMinorUnits?: number | null;
  incomeDeductions?: Array<{
    label: string;
    normalizedLabel: string;
    kind: IncomeDeductionKind;
    payer: IncomeDeductionPayer;
    amountMinorUnits: number;
  }> | null;
  principalMinorUnits: number;
  interestMinorUnits: number;
  currency: string;
  description: string;
  transactionDate: Date;
};

type PreviousPeriodGroup = {
  _id: {
    currency: string;
    type: ReportFlowType;
  };
  amountMinorUnits: number;
};

type MutableMonth = {
  month: string;
  incomeMinorUnits: number;
  expenseMinorUnits: number;
  refundMinorUnits: number;
  loanPaymentMinorUnits: number;
  netCashFlowMinorUnits: number;
};

type MutableBucket = {
  bucket: string;
  label: string;
  incomeMinorUnits: number;
  grossExpenseMinorUnits: number;
  refundMinorUnits: number;
  loanPaymentMinorUnits: number;
};

type MutableSpendingCategory = {
  categoryId: string;
  grossExpenseMinorUnits: number;
  refundMinorUnits: number;
  transactionCount: number;
};

type MutableIncomeCategory = {
  categoryId: string;
  amountMinorUnits: number;
  transactionCount: number;
};

type MutableAccountStats = {
  accountId: string;
  incomeMinorUnits: number;
  grossExpenseMinorUnits: number;
  refundMinorUnits: number;
  loanPaymentMinorUnits: number;
  transactionCount: number;
};

type MutableWeekday = {
  dayIndex: number;
  label: string;
  amountMinorUnits: number;
  transactionCount: number;
};

type MutableCurrencyReport = {
  currency: string;
  currentBalanceMinorUnits: number;
  incomeMinorUnits: number;
  grossExpenseMinorUnits: number;
  refundMinorUnits: number;
  loanPaymentMinorUnits: number;
  loanPrincipalMinorUnits: number;
  loanInterestMinorUnits: number;
  transactionCount: number;
  previousIncomeMinorUnits: number;
  previousGrossExpenseMinorUnits: number;
  previousRefundMinorUnits: number;
  previousLoanPaymentMinorUnits: number;
  grossIncomeMinorUnits: number;
  employeeTaxesMinorUnits: number;
  employeeBenefitsMinorUnits: number;
  employeeOtherDeductionsMinorUnits: number;
  employerContributionsMinorUnits: number;
  deductionsByLabel: Map<string, ReportDeductionTotal>;
  monthly: Map<string, MutableMonth>;
  series: Map<string, MutableBucket>;
  spendingByCategory: Map<string, MutableSpendingCategory>;
  spendingByMerchant: Map<
    string,
    {
      merchantId: string;
      grossExpenseMinorUnits: number;
      refundMinorUnits: number;
      transactionCount: number;
    }
  >;
  incomeByCategory: Map<string, MutableIncomeCategory>;
  byAccount: Map<string, MutableAccountStats>;
  weekdaySpending: MutableWeekday[];
  expenses: RawReportTransaction[];
};

type ReportRange = {
  from: Date;
  through: Date;
  endExclusive: Date;
  previousFrom: Date;
  previousThrough: Date;
  previousEndExclusive: Date;
  dayCount: number;
  months: string[];
  buckets: { key: string; label: string }[];
};

const WEEKDAY_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;
const DAY_MS = 86_400_000;
const MAX_CUSTOM_DAYS = 731;
const MAX_FILTER_IDS = 50;

function dateOnly(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function addMonths(year: number, month: number, offset: number): Date {
  const totalMonths = year * 12 + month + offset;
  return new Date(Date.UTC(Math.floor(totalMonths / 12), totalMonths % 12, 1));
}

function startOfUtcWeek(date: Date): Date {
  const day = date.getUTCDay();
  const diffToMonday = day === 0 ? -6 : 1 - day;
  return new Date(date.getTime() + diffToMonday * DAY_MS);
}

function formatDayLabel(isoDate: string): string {
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${isoDate}T00:00:00.000Z`));
}

function formatMonthLabel(yearMonth: string): string {
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    year: '2-digit',
    timeZone: 'UTC',
  }).format(new Date(`${yearMonth}-01T00:00:00.000Z`));
}

function parseStrictDate(value: string | null, label: string): Date | undefined {
  if (!value) return undefined;
  const trimmed = value.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    throw new InputValidationError(`Enter a valid ${label} date.`);
  }
  const date = new Date(`${trimmed}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime()) || dateOnly(date) !== trimmed) {
    throw new InputValidationError(`Enter a valid ${label} date.`);
  }
  return date;
}

function parseIdList(value: string | null, label: string): string[] | undefined {
  if (!value) return undefined;
  const rawIds = value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
  if (rawIds.length === 0) return undefined;
  if (rawIds.length > MAX_FILTER_IDS) {
    throw new InputValidationError(`Select at most ${MAX_FILTER_IDS} ${label}.`);
  }
  const unique = [...new Set(rawIds)];
  for (const id of unique) {
    if (!/^[a-f\d]{24}$/i.test(id)) {
      throw new InputValidationError(`Choose valid ${label}.`);
    }
  }
  return unique;
}

export function parseReportPeriod(value: string | null): ReportPeriod {
  const period = value ?? 'this-month';
  if (!reportPeriods.includes(period as ReportPeriod)) {
    throw new InputValidationError('Choose a supported report period.');
  }
  return period as ReportPeriod;
}

export function parseReportGranularity(value: string | null): ReportGranularity | undefined {
  if (!value) return undefined;
  if (!reportGranularities.includes(value as ReportGranularity)) {
    throw new InputValidationError('Choose daily, weekly, or monthly granularity.');
  }
  return value as ReportGranularity;
}

export function parseReportQuery(params: URLSearchParams): ReportQueryOptions {
  const period = parseReportPeriod(params.get('period'));
  const granularity = parseReportGranularity(params.get('granularity'));
  const from = parseStrictDate(params.get('from'), 'start');
  const to = parseStrictDate(params.get('to'), 'end');
  if (period === 'custom') {
    if (!from || !to) {
      throw new InputValidationError('Custom report range requires both start and end dates.');
    }
    if (to < from) {
      throw new InputValidationError('End date must be on or after the start date.');
    }
    const spanDays = Math.floor((to.getTime() - from.getTime()) / DAY_MS) + 1;
    if (spanDays > MAX_CUSTOM_DAYS) {
      throw new InputValidationError('Custom report range cannot exceed 2 years.');
    }
  }
  const accountIds = parseIdList(params.get('accountIds'), 'accounts');
  const categoryIds = parseIdList(params.get('categoryIds'), 'categories');
  const typesRaw = params.get('types');
  let types: ReportFlowType[] | undefined;
  if (typesRaw) {
    const parsed = [
      ...new Set(
        typesRaw
          .split(',')
          .map((item) => item.trim())
          .filter(Boolean),
      ),
    ];
    if (parsed.length > 0) {
      for (const item of parsed) {
        if (!reportFlowTypes.includes(item as ReportFlowType)) {
          throw new InputValidationError(
            'Choose income, expense, refund, or loan-payment flow types.',
          );
        }
      }
      types = parsed as ReportFlowType[];
    }
  }
  const includeArchived = params.get('includeArchived') === 'true';

  return {
    period,
    ...(from ? { from } : {}),
    ...(to ? { to } : {}),
    ...(granularity ? { granularity } : {}),
    ...(accountIds ? { accountIds } : {}),
    ...(categoryIds ? { categoryIds } : {}),
    ...(types ? { types } : {}),
    includeArchived,
  };
}

function buildBuckets(
  from: Date,
  through: Date,
  granularity: ReportGranularity,
): { key: string; label: string }[] {
  const buckets: { key: string; label: string }[] = [];
  if (granularity === 'daily') {
    let cursor = new Date(from.getTime());
    while (cursor <= through) {
      const key = dateOnly(cursor);
      buckets.push({ key, label: formatDayLabel(key) });
      cursor = new Date(cursor.getTime() + DAY_MS);
    }
    return buckets;
  }
  if (granularity === 'weekly') {
    let cursor = startOfUtcWeek(from);
    while (cursor <= through) {
      const key = dateOnly(cursor);
      buckets.push({ key, label: `Wk ${formatDayLabel(key)}` });
      cursor = new Date(cursor.getTime() + 7 * DAY_MS);
    }
    return buckets;
  }
  let cursor = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), 1));
  while (cursor <= through) {
    const key = cursor.toISOString().slice(0, 7);
    buckets.push({ key, label: formatMonthLabel(key) });
    cursor = addMonths(cursor.getUTCFullYear(), cursor.getUTCMonth(), 1);
  }
  return buckets;
}

function bucketKeyForDate(date: Date, granularity: ReportGranularity): string {
  if (granularity === 'daily') return dateOnly(date);
  if (granularity === 'weekly') return dateOnly(startOfUtcWeek(date));
  return date.toISOString().slice(0, 7);
}

function resolvePeriodBounds(
  period: ReportPeriod,
  now: Date,
  customFrom?: Date,
  customTo?: Date,
): { from: Date; through: Date } {
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth();
  const today = new Date(Date.UTC(year, month, now.getUTCDate()));

  if (period === 'custom' && customFrom && customTo) {
    return { from: customFrom, through: customTo > today ? today : customTo };
  }

  let from: Date;
  switch (period) {
    case 'year-to-date':
      from = new Date(Date.UTC(year, 0, 1));
      break;
    case 'last-3-months':
      from = addMonths(year, month, -2);
      break;
    case 'last-6-months':
      from = addMonths(year, month, -5);
      break;
    case 'last-12-months':
      from = addMonths(year, month, -11);
      break;
    default:
      from = addMonths(year, month, 0);
      break;
  }
  return { from, through: today };
}

function reportRange(
  period: ReportPeriod,
  now: Date,
  granularity: ReportGranularity,
  customFrom?: Date,
  customTo?: Date,
): ReportRange {
  const { from, through } = resolvePeriodBounds(period, now, customFrom, customTo);
  const endExclusive = new Date(through.getTime() + DAY_MS);
  const dayCount = Math.max(1, Math.round((endExclusive.getTime() - from.getTime()) / DAY_MS));
  const previousEndExclusive = new Date(from.getTime());
  const previousFrom = new Date(from.getTime() - dayCount * DAY_MS);
  const previousThrough = new Date(previousEndExclusive.getTime() - DAY_MS);

  const months: string[] = [];
  let cursor = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), 1));
  while (cursor <= through) {
    months.push(cursor.toISOString().slice(0, 7));
    cursor = addMonths(cursor.getUTCFullYear(), cursor.getUTCMonth(), 1);
  }

  const buckets = buildBuckets(from, through, granularity);
  return {
    from,
    through,
    endExclusive,
    previousFrom,
    previousThrough,
    previousEndExclusive,
    dayCount,
    months,
    buckets,
  };
}

function addSafe(current: number, value: number): number {
  const total = current + value;
  if (!Number.isSafeInteger(total)) {
    throw new RangeError('Report total exceeds supported precision.');
  }
  return total;
}

function totalSafe(values: number[]): number {
  const total = values.reduce((sum, value) => sum + BigInt(value), BigInt(0));
  if (total > BigInt(Number.MAX_SAFE_INTEGER) || total < BigInt(Number.MIN_SAFE_INTEGER)) {
    throw new RangeError('Report total exceeds supported precision.');
  }
  return Number(total);
}

function computeDeltaPercent(current: number, previous: number): number | null {
  if (previous === 0) return null;
  const delta = ((current - previous) / Math.abs(previous)) * 100;
  return Math.round(delta * 10) / 10;
}

function emptyMonth(month: string): MutableMonth {
  return {
    month,
    incomeMinorUnits: 0,
    expenseMinorUnits: 0,
    refundMinorUnits: 0,
    loanPaymentMinorUnits: 0,
    netCashFlowMinorUnits: 0,
  };
}

function createCurrencyReport(
  currency: string,
  months: string[],
  buckets: { key: string; label: string }[],
): MutableCurrencyReport {
  return {
    currency,
    currentBalanceMinorUnits: 0,
    incomeMinorUnits: 0,
    grossExpenseMinorUnits: 0,
    refundMinorUnits: 0,
    loanPaymentMinorUnits: 0,
    loanPrincipalMinorUnits: 0,
    loanInterestMinorUnits: 0,
    transactionCount: 0,
    previousIncomeMinorUnits: 0,
    previousGrossExpenseMinorUnits: 0,
    previousRefundMinorUnits: 0,
    previousLoanPaymentMinorUnits: 0,
    grossIncomeMinorUnits: 0,
    employeeTaxesMinorUnits: 0,
    employeeBenefitsMinorUnits: 0,
    employeeOtherDeductionsMinorUnits: 0,
    employerContributionsMinorUnits: 0,
    deductionsByLabel: new Map(),
    monthly: new Map(months.map((month) => [month, emptyMonth(month)])),
    series: new Map(
      buckets.map((bucket) => [
        bucket.key,
        {
          bucket: bucket.key,
          label: bucket.label,
          incomeMinorUnits: 0,
          grossExpenseMinorUnits: 0,
          refundMinorUnits: 0,
          loanPaymentMinorUnits: 0,
        },
      ]),
    ),
    spendingByCategory: new Map(),
    spendingByMerchant: new Map(),
    incomeByCategory: new Map(),
    byAccount: new Map(),
    weekdaySpending: WEEKDAY_LABELS.map((label, dayIndex) => ({
      dayIndex,
      label,
      amountMinorUnits: 0,
      transactionCount: 0,
    })),
    expenses: [],
  };
}

function resolveGranularity(
  requested: ReportGranularity | undefined,
  period: ReportPeriod,
  from?: Date,
  to?: Date,
): ReportGranularity {
  if (requested) return requested;
  if (period === 'this-month') return 'daily';
  if (period === 'custom' && from && to) {
    const days = Math.floor((to.getTime() - from.getTime()) / DAY_MS) + 1;
    if (days <= 45) return 'daily';
    if (days <= 120) return 'weekly';
  }
  return 'monthly';
}

async function database(): Promise<Db> {
  const db = await getDatabase();
  await applyFinanceMigrations(db);
  return db;
}

function buildTransactionMatch(
  ownerId: string,
  from: Date,
  endExclusive: Date,
  types: ReportFlowType[],
  accountIds: string[],
  categoryIds: string[],
): Document {
  const match: Document = {
    ownerId,
    type: { $in: types },
    transactionDate: { $gte: from, $lt: endExclusive },
    $or: [{ voidedAt: null }, { voidedAt: { $exists: false } }],
  };
  if (accountIds.length > 0) {
    match.accountId = { $in: accountIds.map((id) => new ObjectId(id)) };
  }
  if (categoryIds.length > 0) {
    match.categoryId = { $in: categoryIds.map((id) => new ObjectId(id)) };
  }
  return match;
}

export async function getFinancialReport(
  ownerId: string,
  periodOrOptions: ReportPeriod | ReportQueryOptions,
  now = new Date(),
): Promise<FinancialReport> {
  const options: ReportQueryOptions =
    typeof periodOrOptions === 'string' ? { period: periodOrOptions } : periodOrOptions;
  const period = options.period;
  const granularity = resolveGranularity(options.granularity, period, options.from, options.to);
  const selectedAccountIds = options.accountIds ?? [];
  const selectedCategoryIds = options.categoryIds ?? [];
  const selectedTypes: ReportFlowType[] =
    options.types && options.types.length > 0 ? options.types : [...reportFlowTypes];
  const includeArchived = options.includeArchived ?? false;

  const range = reportRange(period, now, granularity, options.from, options.to);
  const db = await database();

  const currentMatch = buildTransactionMatch(
    ownerId,
    range.from,
    range.endExclusive,
    selectedTypes,
    selectedAccountIds,
    selectedCategoryIds,
  );
  const previousMatch = buildTransactionMatch(
    ownerId,
    range.previousFrom,
    range.previousEndExclusive,
    selectedTypes,
    selectedAccountIds,
    selectedCategoryIds,
  );

  const [transactions, previousGroups, allAccounts, allCategories, allMerchants] =
    await Promise.all([
      db
        .collection<RawReportTransaction>('transactions')
        .find(currentMatch, {
          projection: {
            _id: 1,
            type: 1,
            accountId: 1,
            categoryId: 1,
            merchantId: 1,
            splits: 1,
            amountMinorUnits: 1,
            grossAmountMinorUnits: 1,
            incomeDeductions: 1,
            principalMinorUnits: 1,
            interestMinorUnits: 1,
            currency: 1,
            description: 1,
            transactionDate: 1,
          },
        })
        .sort({ transactionDate: 1, _id: 1 })
        .toArray(),
      db
        .collection('transactions')
        .aggregate<PreviousPeriodGroup>([
          { $match: previousMatch },
          {
            $group: {
              _id: { currency: '$currency', type: '$type' },
              amountMinorUnits: { $sum: '$amountMinorUnits' },
            },
          },
        ])
        .toArray(),
      listAccounts(ownerId, true),
      listCategories(ownerId, true),
      listMerchants(ownerId, true),
    ]);

  const accountsById = new Map<string, AccountRecord>(
    allAccounts.map((account) => [account.id, account]),
  );
  const categoriesById = new Map<string, CategoryRecord>(
    allCategories.map((category) => [category.id, category]),
  );
  const merchantsById = new Map<string, MerchantRecord>(
    allMerchants.map((merchant) => [merchant.id, merchant]),
  );

  const selectedAccountSet = new Set(selectedAccountIds);
  const visibleAccounts = allAccounts.filter((account) => {
    if (!includeArchived && account.archived) return false;
    if (selectedAccountSet.size > 0 && !selectedAccountSet.has(account.id)) return false;
    return true;
  });

  const reports = new Map<string, MutableCurrencyReport>();
  const getCurrency = (currency: string) => {
    let report = reports.get(currency);
    if (!report) {
      report = createCurrencyReport(currency, range.months, range.buckets);
      reports.set(currency, report);
    }
    return report;
  };

  for (const account of visibleAccounts) {
    const report = getCurrency(account.currency);
    report.currentBalanceMinorUnits = addSafe(
      report.currentBalanceMinorUnits,
      account.currentBalanceMinorUnits,
    );
    report.byAccount.set(account.id, {
      accountId: account.id,
      incomeMinorUnits: 0,
      grossExpenseMinorUnits: 0,
      refundMinorUnits: 0,
      loanPaymentMinorUnits: 0,
      transactionCount: 0,
    });
  }

  for (const group of previousGroups) {
    const report = reports.get(group._id.currency);
    if (!report) continue;
    if (group._id.type === 'income') {
      report.previousIncomeMinorUnits = addSafe(
        report.previousIncomeMinorUnits,
        group.amountMinorUnits,
      );
    } else if (group._id.type === 'expense') {
      report.previousGrossExpenseMinorUnits = addSafe(
        report.previousGrossExpenseMinorUnits,
        group.amountMinorUnits,
      );
    } else if (group._id.type === 'refund') {
      report.previousRefundMinorUnits = addSafe(
        report.previousRefundMinorUnits,
        group.amountMinorUnits,
      );
    } else {
      report.previousLoanPaymentMinorUnits = addSafe(
        report.previousLoanPaymentMinorUnits,
        group.amountMinorUnits,
      );
    }
  }

  for (const tx of transactions) {
    const report = getCurrency(tx.currency);
    const monthKey = tx.transactionDate.toISOString().slice(0, 7);
    const month = report.monthly.get(monthKey);
    const bucketKey = bucketKeyForDate(tx.transactionDate, granularity);
    const bucket = report.series.get(bucketKey);
    const accountId = tx.accountId.toHexString();
    let accountStats = report.byAccount.get(accountId);
    if (!accountStats) {
      accountStats = {
        accountId,
        incomeMinorUnits: 0,
        grossExpenseMinorUnits: 0,
        refundMinorUnits: 0,
        loanPaymentMinorUnits: 0,
        transactionCount: 0,
      };
      report.byAccount.set(accountId, accountStats);
    }

    report.transactionCount += 1;
    accountStats.transactionCount += 1;

    if (tx.type === 'income') {
      report.incomeMinorUnits = addSafe(report.incomeMinorUnits, tx.amountMinorUnits);
      report.grossIncomeMinorUnits = addSafe(
        report.grossIncomeMinorUnits,
        tx.grossAmountMinorUnits ?? tx.amountMinorUnits,
      );
      if (tx.incomeDeductions?.length) {
        for (const item of tx.incomeDeductions) {
          if (item.payer === 'employer') {
            report.employerContributionsMinorUnits = addSafe(
              report.employerContributionsMinorUnits,
              item.amountMinorUnits,
            );
          } else if (item.kind === 'tax') {
            report.employeeTaxesMinorUnits = addSafe(
              report.employeeTaxesMinorUnits,
              item.amountMinorUnits,
            );
          } else if (item.kind === 'benefit') {
            report.employeeBenefitsMinorUnits = addSafe(
              report.employeeBenefitsMinorUnits,
              item.amountMinorUnits,
            );
          } else {
            report.employeeOtherDeductionsMinorUnits = addSafe(
              report.employeeOtherDeductionsMinorUnits,
              item.amountMinorUnits,
            );
          }
          const key = `${item.payer}:${item.kind}:${item.normalizedLabel}`;
          const existing = report.deductionsByLabel.get(key) ?? {
            label: item.label,
            kind: item.kind,
            payer: item.payer,
            amountMinorUnits: 0,
            count: 0,
          };
          existing.amountMinorUnits = addSafe(existing.amountMinorUnits, item.amountMinorUnits);
          existing.count += 1;
          report.deductionsByLabel.set(key, existing);
        }
      }
      accountStats.incomeMinorUnits = addSafe(accountStats.incomeMinorUnits, tx.amountMinorUnits);
      if (month) month.incomeMinorUnits = addSafe(month.incomeMinorUnits, tx.amountMinorUnits);
      if (bucket) bucket.incomeMinorUnits = addSafe(bucket.incomeMinorUnits, tx.amountMinorUnits);
      if (tx.categoryId) {
        const categoryId = tx.categoryId.toHexString();
        const current = report.incomeByCategory.get(categoryId) ?? {
          categoryId,
          amountMinorUnits: 0,
          transactionCount: 0,
        };
        current.amountMinorUnits = addSafe(current.amountMinorUnits, tx.amountMinorUnits);
        current.transactionCount += 1;
        report.incomeByCategory.set(categoryId, current);
      }
    } else if (tx.type === 'expense') {
      report.grossExpenseMinorUnits = addSafe(report.grossExpenseMinorUnits, tx.amountMinorUnits);
      accountStats.grossExpenseMinorUnits = addSafe(
        accountStats.grossExpenseMinorUnits,
        tx.amountMinorUnits,
      );
      if (month) month.expenseMinorUnits = addSafe(month.expenseMinorUnits, tx.amountMinorUnits);
      if (bucket) {
        bucket.grossExpenseMinorUnits = addSafe(bucket.grossExpenseMinorUnits, tx.amountMinorUnits);
      }
      const utcDay = tx.transactionDate.getUTCDay();
      const monBasedIndex = utcDay === 0 ? 6 : utcDay - 1;
      const weekday = report.weekdaySpending[monBasedIndex];
      weekday.amountMinorUnits = addSafe(weekday.amountMinorUnits, tx.amountMinorUnits);
      weekday.transactionCount += 1;
      report.expenses.push(tx);

      if (tx.splits?.length) {
        for (const split of tx.splits) {
          const categoryId = split.categoryId.toHexString();
          const current = report.spendingByCategory.get(categoryId) ?? {
            categoryId,
            grossExpenseMinorUnits: 0,
            refundMinorUnits: 0,
            transactionCount: 0,
          };
          current.grossExpenseMinorUnits = addSafe(
            current.grossExpenseMinorUnits,
            split.amountMinorUnits,
          );
          current.transactionCount += 1;
          report.spendingByCategory.set(categoryId, current);
        }
      } else if (tx.categoryId) {
        const categoryId = tx.categoryId.toHexString();
        const current = report.spendingByCategory.get(categoryId) ?? {
          categoryId,
          grossExpenseMinorUnits: 0,
          refundMinorUnits: 0,
          transactionCount: 0,
        };
        current.grossExpenseMinorUnits = addSafe(
          current.grossExpenseMinorUnits,
          tx.amountMinorUnits,
        );
        current.transactionCount += 1;
        report.spendingByCategory.set(categoryId, current);
      }
      if (tx.merchantId) {
        const merchantId = tx.merchantId.toHexString();
        const current = report.spendingByMerchant.get(merchantId) ?? {
          merchantId,
          grossExpenseMinorUnits: 0,
          refundMinorUnits: 0,
          transactionCount: 0,
        };
        current.grossExpenseMinorUnits = addSafe(
          current.grossExpenseMinorUnits,
          tx.amountMinorUnits,
        );
        current.transactionCount += 1;
        report.spendingByMerchant.set(merchantId, current);
      }
    } else if (tx.type === 'refund') {
      report.refundMinorUnits = addSafe(report.refundMinorUnits, tx.amountMinorUnits);
      accountStats.refundMinorUnits = addSafe(accountStats.refundMinorUnits, tx.amountMinorUnits);
      if (month) month.refundMinorUnits = addSafe(month.refundMinorUnits, tx.amountMinorUnits);
      if (bucket) bucket.refundMinorUnits = addSafe(bucket.refundMinorUnits, tx.amountMinorUnits);
      if (tx.categoryId) {
        const categoryId = tx.categoryId.toHexString();
        const current = report.spendingByCategory.get(categoryId) ?? {
          categoryId,
          grossExpenseMinorUnits: 0,
          refundMinorUnits: 0,
          transactionCount: 0,
        };
        current.refundMinorUnits = addSafe(current.refundMinorUnits, tx.amountMinorUnits);
        report.spendingByCategory.set(categoryId, current);
      }
      if (tx.merchantId) {
        const merchantId = tx.merchantId.toHexString();
        const current = report.spendingByMerchant.get(merchantId) ?? {
          merchantId,
          grossExpenseMinorUnits: 0,
          refundMinorUnits: 0,
          transactionCount: 0,
        };
        current.refundMinorUnits = addSafe(current.refundMinorUnits, tx.amountMinorUnits);
        report.spendingByMerchant.set(merchantId, current);
      }
    } else {
      report.loanPaymentMinorUnits = addSafe(report.loanPaymentMinorUnits, tx.amountMinorUnits);
      report.loanPrincipalMinorUnits = addSafe(
        report.loanPrincipalMinorUnits,
        tx.principalMinorUnits,
      );
      report.loanInterestMinorUnits = addSafe(report.loanInterestMinorUnits, tx.interestMinorUnits);
      accountStats.loanPaymentMinorUnits = addSafe(
        accountStats.loanPaymentMinorUnits,
        tx.amountMinorUnits,
      );
      if (month) {
        month.loanPaymentMinorUnits = addSafe(month.loanPaymentMinorUnits, tx.amountMinorUnits);
      }
      if (bucket) {
        bucket.loanPaymentMinorUnits = addSafe(bucket.loanPaymentMinorUnits, tx.amountMinorUnits);
      }
    }
  }

  const currencies: CurrencyReport[] = [...reports.values()]
    .sort((left, right) => left.currency.localeCompare(right.currency))
    .map((report) => {
      const monthly = [...report.monthly.values()].map((month) => ({
        ...month,
        netCashFlowMinorUnits: totalSafe([
          month.incomeMinorUnits,
          -month.expenseMinorUnits,
          month.refundMinorUnits,
          -month.loanPaymentMinorUnits,
        ]),
      }));

      let runningNet = 0;
      const series: ReportTimeBucket[] = [...report.series.values()].map((bucket) => {
        const netExpenseMinorUnits = totalSafe([
          bucket.grossExpenseMinorUnits,
          -bucket.refundMinorUnits,
        ]);
        const netCashFlowMinorUnits = totalSafe([
          bucket.incomeMinorUnits,
          -bucket.grossExpenseMinorUnits,
          bucket.refundMinorUnits,
          -bucket.loanPaymentMinorUnits,
        ]);
        runningNet = addSafe(runningNet, netCashFlowMinorUnits);
        return {
          bucket: bucket.bucket,
          label: bucket.label,
          incomeMinorUnits: bucket.incomeMinorUnits,
          grossExpenseMinorUnits: bucket.grossExpenseMinorUnits,
          refundMinorUnits: bucket.refundMinorUnits,
          netExpenseMinorUnits,
          loanPaymentMinorUnits: bucket.loanPaymentMinorUnits,
          netCashFlowMinorUnits,
          cumulativeNetMinorUnits: runningNet,
        };
      });

      const netExpenseMinorUnits = totalSafe([
        report.grossExpenseMinorUnits,
        -report.refundMinorUnits,
      ]);
      const positiveSpendingTotal = [...report.spendingByCategory.values()].reduce((sum, item) => {
        const net = totalSafe([item.grossExpenseMinorUnits, -item.refundMinorUnits]);
        return net > 0 ? addSafe(sum, net) : sum;
      }, 0);

      const spendingByCategory: ReportSpendingCategoryTotal[] = [
        ...report.spendingByCategory.values(),
      ]
        .map((item) => {
          const category = categoriesById.get(item.categoryId);
          const amountMinorUnits = totalSafe([item.grossExpenseMinorUnits, -item.refundMinorUnits]);
          const sharePercent =
            positiveSpendingTotal > 0 && amountMinorUnits > 0
              ? Math.round((amountMinorUnits / positiveSpendingTotal) * 1000) / 10
              : 0;
          return {
            categoryId: item.categoryId,
            categoryName: category?.name ?? 'Unavailable category',
            color: category?.color ?? 'gray',
            grossExpenseMinorUnits: item.grossExpenseMinorUnits,
            refundMinorUnits: item.refundMinorUnits,
            amountMinorUnits,
            transactionCount: item.transactionCount,
            sharePercent,
          };
        })
        .sort((left, right) => right.amountMinorUnits - left.amountMinorUnits);

      const spendingByMerchant: ReportMerchantTotal[] = [...report.spendingByMerchant.values()]
        .map((item) => {
          const merchant = merchantsById.get(item.merchantId);
          const amountMinorUnits = totalSafe([item.grossExpenseMinorUnits, -item.refundMinorUnits]);
          const sharePercent =
            netExpenseMinorUnits > 0 && amountMinorUnits > 0
              ? Math.round((amountMinorUnits / netExpenseMinorUnits) * 1000) / 10
              : 0;
          return {
            merchantId: item.merchantId,
            merchantName: merchant?.name ?? 'Unavailable merchant',
            grossExpenseMinorUnits: item.grossExpenseMinorUnits,
            refundMinorUnits: item.refundMinorUnits,
            amountMinorUnits,
            transactionCount: item.transactionCount,
            sharePercent,
          };
        })
        .sort((left, right) => right.amountMinorUnits - left.amountMinorUnits);

      const incomeByCategory: ReportCategoryTotal[] = [...report.incomeByCategory.values()]
        .map((item) => {
          const category = categoriesById.get(item.categoryId);
          const sharePercent =
            report.incomeMinorUnits > 0
              ? Math.round((item.amountMinorUnits / report.incomeMinorUnits) * 1000) / 10
              : 0;
          return {
            categoryId: item.categoryId,
            categoryName: category?.name ?? 'Unavailable category',
            color: category?.color ?? 'green',
            amountMinorUnits: item.amountMinorUnits,
            transactionCount: item.transactionCount,
            sharePercent,
          };
        })
        .sort((left, right) => right.amountMinorUnits - left.amountMinorUnits);

      const byAccount: ReportAccountBreakdown[] = [...report.byAccount.values()]
        .map((stats) => {
          const account = accountsById.get(stats.accountId);
          const accountNetExpense = totalSafe([
            stats.grossExpenseMinorUnits,
            -stats.refundMinorUnits,
          ]);
          const netFlowMinorUnits = totalSafe([
            stats.incomeMinorUnits,
            -stats.grossExpenseMinorUnits,
            stats.refundMinorUnits,
            -stats.loanPaymentMinorUnits,
          ]);
          return {
            accountId: stats.accountId,
            accountName: account?.name ?? 'Unavailable account',
            accountType: account?.type ?? 'other',
            archived: account?.archived ?? false,
            currentBalanceMinorUnits: account?.currentBalanceMinorUnits ?? 0,
            incomeMinorUnits: stats.incomeMinorUnits,
            netExpenseMinorUnits: accountNetExpense,
            loanPaymentMinorUnits: stats.loanPaymentMinorUnits,
            netFlowMinorUnits,
            transactionCount: stats.transactionCount,
          };
        })
        .sort((left, right) => {
          const leftVolume =
            left.incomeMinorUnits + left.netExpenseMinorUnits + left.loanPaymentMinorUnits;
          const rightVolume =
            right.incomeMinorUnits + right.netExpenseMinorUnits + right.loanPaymentMinorUnits;
          if (rightVolume !== leftVolume) return rightVolume - leftVolume;
          return left.accountName.localeCompare(right.accountName);
        });

      const weekdaySpending: ReportWeekdayTotal[] = report.weekdaySpending.map((day) => ({
        dayIndex: day.dayIndex,
        label: day.label,
        amountMinorUnits: day.amountMinorUnits,
        transactionCount: day.transactionCount,
        averageMinorUnits:
          day.transactionCount > 0 ? Math.round(day.amountMinorUnits / day.transactionCount) : 0,
      }));

      const topExpenses: ReportTopTransaction[] = [...report.expenses]
        .sort((left, right) => right.amountMinorUnits - left.amountMinorUnits)
        .slice(0, 8)
        .map((tx) => {
          const account = accountsById.get(tx.accountId.toHexString());
          const category = tx.categoryId ? categoriesById.get(tx.categoryId.toHexString()) : null;
          return {
            id: tx._id.toHexString(),
            description: tx.description,
            amountMinorUnits: tx.amountMinorUnits,
            transactionDate: dateOnly(tx.transactionDate),
            accountId: tx.accountId.toHexString(),
            accountName: account?.name ?? 'Unavailable account',
            categoryName: category?.name ?? null,
          };
        });

      const netCashFlowMinorUnits = totalSafe([
        report.incomeMinorUnits,
        -report.grossExpenseMinorUnits,
        report.refundMinorUnits,
        -report.loanPaymentMinorUnits,
      ]);

      const previousNetExpenseMinorUnits = totalSafe([
        report.previousGrossExpenseMinorUnits,
        -report.previousRefundMinorUnits,
      ]);
      const previousNetCashFlowMinorUnits = totalSafe([
        report.previousIncomeMinorUnits,
        -report.previousGrossExpenseMinorUnits,
        report.previousRefundMinorUnits,
        -report.previousLoanPaymentMinorUnits,
      ]);

      const comparison: ReportPeriodComparison = {
        previousFrom: dateOnly(range.previousFrom),
        previousThrough: dateOnly(range.previousThrough),
        previousIncomeMinorUnits: report.previousIncomeMinorUnits,
        previousNetExpenseMinorUnits,
        previousNetCashFlowMinorUnits,
        incomeDeltaPercent: computeDeltaPercent(
          report.incomeMinorUnits,
          report.previousIncomeMinorUnits,
        ),
        expenseDeltaPercent: computeDeltaPercent(
          netExpenseMinorUnits,
          previousNetExpenseMinorUnits,
        ),
        netCashFlowDeltaPercent: computeDeltaPercent(
          netCashFlowMinorUnits,
          previousNetCashFlowMinorUnits,
        ),
      };

      const totalOutflow = addSafe(Math.max(0, netExpenseMinorUnits), report.loanPaymentMinorUnits);
      const savingsRatePercent =
        report.incomeMinorUnits > 0
          ? Math.round((netCashFlowMinorUnits / report.incomeMinorUnits) * 1000) / 10
          : null;
      const monthCount = Math.max(1, range.months.length);

      return {
        currency: report.currency,
        currentBalanceMinorUnits: report.currentBalanceMinorUnits,
        incomeMinorUnits: report.incomeMinorUnits,
        grossExpenseMinorUnits: report.grossExpenseMinorUnits,
        refundMinorUnits: report.refundMinorUnits,
        netExpenseMinorUnits,
        loanPaymentMinorUnits: report.loanPaymentMinorUnits,
        loanPrincipalMinorUnits: report.loanPrincipalMinorUnits,
        loanInterestMinorUnits: report.loanInterestMinorUnits,
        netCashFlowMinorUnits,
        transactionCount: report.transactionCount,
        savingsRatePercent,
        averageMonthlySpendMinorUnits: Math.round(totalOutflow / monthCount),
        averageDailySpendMinorUnits: Math.round(totalOutflow / range.dayCount),
        comparison,
        incomeBreakdown: {
          grossIncomeMinorUnits: report.grossIncomeMinorUnits,
          employeeTaxesMinorUnits: report.employeeTaxesMinorUnits,
          employeeBenefitsMinorUnits: report.employeeBenefitsMinorUnits,
          employeeOtherDeductionsMinorUnits: report.employeeOtherDeductionsMinorUnits,
          employerContributionsMinorUnits: report.employerContributionsMinorUnits,
          deductionsByLabel: [...report.deductionsByLabel.values()].sort(
            (a, b) => b.amountMinorUnits - a.amountMinorUnits,
          ),
        },
        monthly,
        series,
        spendingByCategory,
        spendingByMerchant,
        incomeByCategory,
        byAccount,
        weekdaySpending,
        topExpenses,
      };
    });

  return {
    period,
    granularity,
    from: dateOnly(range.from),
    through: dateOnly(range.through),
    generatedAt: new Date().toISOString(),
    appliedFilters: {
      accountIds: selectedAccountIds,
      categoryIds: selectedCategoryIds,
      types: selectedTypes,
      includeArchived,
    },
    availableAccounts: allAccounts.map((account) => ({
      id: account.id,
      name: account.name,
      type: account.type,
      currency: account.currency,
      archived: account.archived,
    })),
    availableCategories: allCategories.map((category) => ({
      id: category.id,
      name: category.name,
      type: category.type,
      color: category.color,
      archived: category.archived,
    })),
    currencies,
  };
}
