import 'server-only';

import { ObjectId, type Db } from 'mongodb';
import { getDatabase } from './mongodb';
import { applyFinanceMigrations } from './migrations';
import { listAccounts } from './repository';
import { InputValidationError } from './validation';
import type {
  CurrencyReport,
  FinancialReport,
  ReportCategoryTotal,
  ReportPeriod,
  ReportSpendingCategoryTotal,
} from './report-types';
import { reportPeriods } from './report-types';

type GroupedTransactionTotal = {
  _id: {
    currency: string;
    type: 'income' | 'expense' | 'refund' | 'loan-payment';
    categoryId: ObjectId | null;
    month: string;
  };
  amountMinorUnits: number;
  principalMinorUnits: number;
  interestMinorUnits: number;
};

type MutableMonth = {
  month: string;
  incomeMinorUnits: number;
  expenseMinorUnits: number;
  refundMinorUnits: number;
  loanPaymentMinorUnits: number;
  netCashFlowMinorUnits: number;
};

type MutableSpendingCategory = {
  categoryId: string;
  grossExpenseMinorUnits: number;
  refundMinorUnits: number;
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
  monthly: Map<string, MutableMonth>;
  spendingByCategory: Map<string, MutableSpendingCategory>;
  incomeByCategory: Map<string, number>;
};

type ReportRange = { from: Date; through: Date; endExclusive: Date; months: string[] };

function dateOnly(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function addMonths(year: number, month: number, offset: number): Date {
  const totalMonths = year * 12 + month + offset;
  return new Date(Date.UTC(Math.floor(totalMonths / 12), totalMonths % 12, 1));
}

export function parseReportPeriod(value: string | null): ReportPeriod {
  const period = value ?? 'this-month';
  if (!reportPeriods.includes(period as ReportPeriod)) {
    throw new InputValidationError('Choose a supported report period.');
  }
  return period as ReportPeriod;
}

function reportRange(period: ReportPeriod, now: Date): ReportRange {
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth();
  const today = new Date(Date.UTC(year, month, now.getUTCDate()));
  const from =
    period === 'year-to-date'
      ? new Date(Date.UTC(year, 0, 1))
      : addMonths(
          year,
          month,
          period === 'last-3-months' ? -2 : period === 'last-12-months' ? -11 : 0,
        );
  const endExclusive = new Date(today);
  endExclusive.setUTCDate(endExclusive.getUTCDate() + 1);
  const months: string[] = [];
  let cursor = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), 1));
  while (cursor <= today) {
    months.push(cursor.toISOString().slice(0, 7));
    cursor = addMonths(cursor.getUTCFullYear(), cursor.getUTCMonth(), 1);
  }
  return { from, through: today, endExclusive, months };
}

function addSafe(current: number, value: number): number {
  const total = current + value;
  if (!Number.isSafeInteger(total))
    throw new RangeError('Report total exceeds supported precision.');
  return total;
}

function totalSafe(values: number[]): number {
  const total = values.reduce((sum, value) => sum + BigInt(value), BigInt(0));
  if (total > BigInt(Number.MAX_SAFE_INTEGER) || total < BigInt(Number.MIN_SAFE_INTEGER)) {
    throw new RangeError('Report total exceeds supported precision.');
  }
  return Number(total);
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

function createCurrencyReport(currency: string, months: string[]): MutableCurrencyReport {
  return {
    currency,
    currentBalanceMinorUnits: 0,
    incomeMinorUnits: 0,
    grossExpenseMinorUnits: 0,
    refundMinorUnits: 0,
    loanPaymentMinorUnits: 0,
    loanPrincipalMinorUnits: 0,
    loanInterestMinorUnits: 0,
    monthly: new Map(months.map((month) => [month, emptyMonth(month)])),
    spendingByCategory: new Map(),
    incomeByCategory: new Map(),
  };
}

async function database(): Promise<Db> {
  const db = await getDatabase();
  await applyFinanceMigrations(db);
  return db;
}

export async function getFinancialReport(
  ownerId: string,
  period: ReportPeriod,
  now = new Date(),
): Promise<FinancialReport> {
  const range = reportRange(period, now);
  const db = await database();
  const [groups, accounts] = await Promise.all([
    db
      .collection('transactions')
      .aggregate<GroupedTransactionTotal>([
        {
          $match: {
            ownerId,
            type: { $in: ['income', 'expense', 'refund', 'loan-payment'] },
            transactionDate: { $gte: range.from, $lt: range.endExclusive },
          },
        },
        {
          $group: {
            _id: {
              currency: '$currency',
              type: '$type',
              categoryId: '$categoryId',
              month: {
                $dateToString: { date: '$transactionDate', format: '%Y-%m', timezone: 'UTC' },
              },
            },
            amountMinorUnits: { $sum: '$amountMinorUnits' },
            principalMinorUnits: { $sum: '$principalMinorUnits' },
            interestMinorUnits: { $sum: '$interestMinorUnits' },
          },
        },
        { $sort: { '_id.currency': 1, '_id.month': 1 } },
      ])
      .toArray(),
    listAccounts(ownerId),
  ]);

  const reports = new Map<string, MutableCurrencyReport>();
  const getCurrency = (currency: string) => {
    let report = reports.get(currency);
    if (!report) {
      report = createCurrencyReport(currency, range.months);
      reports.set(currency, report);
    }
    return report;
  };

  for (const account of accounts) {
    const report = getCurrency(account.currency);
    report.currentBalanceMinorUnits = addSafe(
      report.currentBalanceMinorUnits,
      account.currentBalanceMinorUnits,
    );
  }

  const categoryIds = new Set<string>();
  for (const group of groups) {
    const report = getCurrency(group._id.currency);
    const month = report.monthly.get(group._id.month);
    if (!month) continue;

    if (group._id.type === 'income') {
      report.incomeMinorUnits = addSafe(report.incomeMinorUnits, group.amountMinorUnits);
      month.incomeMinorUnits = addSafe(month.incomeMinorUnits, group.amountMinorUnits);
      if (group._id.categoryId) {
        const categoryId = group._id.categoryId.toHexString();
        categoryIds.add(categoryId);
        report.incomeByCategory.set(
          categoryId,
          addSafe(report.incomeByCategory.get(categoryId) ?? 0, group.amountMinorUnits),
        );
      }
    } else if (group._id.type === 'expense') {
      report.grossExpenseMinorUnits = addSafe(
        report.grossExpenseMinorUnits,
        group.amountMinorUnits,
      );
      month.expenseMinorUnits = addSafe(month.expenseMinorUnits, group.amountMinorUnits);
      if (group._id.categoryId) {
        const categoryId = group._id.categoryId.toHexString();
        categoryIds.add(categoryId);
        const category = report.spendingByCategory.get(categoryId) ?? {
          categoryId,
          grossExpenseMinorUnits: 0,
          refundMinorUnits: 0,
        };
        category.grossExpenseMinorUnits = addSafe(
          category.grossExpenseMinorUnits,
          group.amountMinorUnits,
        );
        report.spendingByCategory.set(categoryId, category);
      }
    } else if (group._id.type === 'refund') {
      report.refundMinorUnits = addSafe(report.refundMinorUnits, group.amountMinorUnits);
      month.refundMinorUnits = addSafe(month.refundMinorUnits, group.amountMinorUnits);
      if (group._id.categoryId) {
        const categoryId = group._id.categoryId.toHexString();
        categoryIds.add(categoryId);
        const category = report.spendingByCategory.get(categoryId) ?? {
          categoryId,
          grossExpenseMinorUnits: 0,
          refundMinorUnits: 0,
        };
        category.refundMinorUnits = addSafe(category.refundMinorUnits, group.amountMinorUnits);
        report.spendingByCategory.set(categoryId, category);
      }
    } else {
      report.loanPaymentMinorUnits = addSafe(report.loanPaymentMinorUnits, group.amountMinorUnits);
      report.loanPrincipalMinorUnits = addSafe(
        report.loanPrincipalMinorUnits,
        group.principalMinorUnits,
      );
      report.loanInterestMinorUnits = addSafe(
        report.loanInterestMinorUnits,
        group.interestMinorUnits,
      );
      month.loanPaymentMinorUnits = addSafe(month.loanPaymentMinorUnits, group.amountMinorUnits);
    }
  }

  const categoryIdsAsObjectIds = [...categoryIds].map((id) => new ObjectId(id));
  const categoryDocuments = categoryIdsAsObjectIds.length
    ? await db
        .collection<{ _id: ObjectId; ownerId: string; name: string }>('categories')
        .find({ ownerId, _id: { $in: categoryIdsAsObjectIds } })
        .project({ _id: 1, name: 1 })
        .toArray()
    : [];
  const categoryNames = new Map(
    categoryDocuments.map((category) => [category._id.toHexString(), category.name]),
  );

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
      const spendingByCategory: ReportSpendingCategoryTotal[] = [
        ...report.spendingByCategory.values(),
      ]
        .map((category) => ({
          ...category,
          categoryName: categoryNames.get(category.categoryId) ?? 'Unavailable category',
          amountMinorUnits: totalSafe([
            category.grossExpenseMinorUnits,
            -category.refundMinorUnits,
          ]),
        }))
        .sort((left, right) => right.amountMinorUnits - left.amountMinorUnits);
      const incomeByCategory: ReportCategoryTotal[] = [...report.incomeByCategory.entries()]
        .map(([categoryId, amountMinorUnits]) => ({
          categoryId,
          categoryName: categoryNames.get(categoryId) ?? 'Unavailable category',
          amountMinorUnits,
        }))
        .sort((left, right) => right.amountMinorUnits - left.amountMinorUnits);

      return {
        currency: report.currency,
        currentBalanceMinorUnits: report.currentBalanceMinorUnits,
        incomeMinorUnits: report.incomeMinorUnits,
        grossExpenseMinorUnits: report.grossExpenseMinorUnits,
        refundMinorUnits: report.refundMinorUnits,
        netExpenseMinorUnits: totalSafe([report.grossExpenseMinorUnits, -report.refundMinorUnits]),
        loanPaymentMinorUnits: report.loanPaymentMinorUnits,
        loanPrincipalMinorUnits: report.loanPrincipalMinorUnits,
        loanInterestMinorUnits: report.loanInterestMinorUnits,
        netCashFlowMinorUnits: totalSafe([
          report.incomeMinorUnits,
          -report.grossExpenseMinorUnits,
          report.refundMinorUnits,
          -report.loanPaymentMinorUnits,
        ]),
        monthly,
        spendingByCategory,
        incomeByCategory,
      };
    });

  return {
    period,
    from: dateOnly(range.from),
    through: dateOnly(range.through),
    generatedAt: new Date().toISOString(),
    currencies,
  };
}
