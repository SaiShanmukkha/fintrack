import 'server-only';

import { createHash } from 'node:crypto';
import { ObjectId, type ClientSession, type Collection, type Db, type Document } from 'mongodb';
import { formatMoney } from '@/lib/format-money';
import { getDatabase, getMongoClient } from './mongodb';
import { applyFinanceMigrations } from './migrations';
import {
  deleteReceiptObject,
  getReceiptObject,
  isReceiptStorageConfigured,
  maximumReceiptsPerTransaction,
  maximumStatementsPerMonth,
  putReceiptObject,
  validateReceiptUpload,
  validateStatementUpload,
} from './receipt-storage';
import {
  defaultCategories,
  defaultDeductionSuggestions,
  paymentMethodLabels,
  type AccountDetailSummary,
  type AccountMonthReconciliationRecord,
  type AccountMonthStatementRecord,
  type AccountRecord,
  type AccountTimelineReport,
  type BudgetRecord,
  type CategoryRecord,
  type CreateBudgetInput,
  type CreateLoanInput,
  type CreateLoanPaymentInput,
  type CreateAccountInput,
  type CreateCategoryInput,
  type CreateMerchantInput,
  type CreatePaycheckTemplateInput,
  type CreateRefundInput,
  type CreateRecurringScheduleInput,
  type CreateTransactionInput,
  type CsvImportResult,
  type CsvImportRowInput,
  type DeductionSuggestion,
  type IncomeDeductionKind,
  type IncomeDeductionPayer,
  type IncomeDeductionRecord,
  type LoanInterestMethod,
  type LoanRecord,
  type LoanStatus,
  type MerchantRecord,
  type PaycheckTemplateRecord,
  type PaymentMethod,
  type ProfileSummary,
  type RecurringScheduleRecord,
  type RecurringStatus,
  type SuggestionsPayload,
  type TimelineTransferItem,
  type TransactionAuditAction,
  type TransactionAuditChange,
  type TransactionAuditEntry,
  type TransactionDetailRecord,
  type TransactionFilters,
  type TransactionFlag,
  type TransactionReceiptRecord,
  type TransactionRecord,
  type TransactionSplitRecord,
  type UpdateAccountInput,
  type UpdateMerchantInput,
  type UpdateTransactionInput,
  type UpsertMonthReconciliationInput,
} from './types';
import { buildAccountTimeline } from './timeline';
import {
  ConflictError,
  InputValidationError,
  NotFoundError,
  normalizeName,
  parseMoneyInput,
  parsePositiveMoneyInput,
} from './validation';
import { dateOnly, nextOccurrenceDate } from './recurrence';
import {
  allocateLoanPayment,
  calculateEstimatedMonthlyPaymentMinorUnits,
  calculateMonthlyInterestMinorUnits,
} from './loan-calculations';

type AccountDocument = {
  _id: ObjectId;
  ownerId: string;
  name: string;
  normalizedName: string;
  institution: string;
  type: AccountRecord['type'];
  currency: string;
  openingBalanceMinorUnits: number;
  openingBalanceDate?: Date | null;
  creditLimitMinorUnits?: number | null;
  statementClosingDay?: number | null;
  paymentDueDay?: number | null;
  archived: boolean;
  recycledAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
  schemaVersion: 1;
};

type CategoryDocument = {
  _id: ObjectId;
  ownerId: string;
  name: string;
  normalizedName: string;
  type: CategoryRecord['type'];
  icon: string;
  color: string;
  isDefault: boolean;
  defaultKey?: string;
  archived: boolean;
  recycledAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
  schemaVersion: 1;
};

type MerchantDocument = {
  _id: ObjectId;
  ownerId: string;
  name: string;
  normalizedName: string;
  isDefault: boolean;
  defaultKey?: string;
  archived: boolean;
  recycledAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
  schemaVersion: 1;
};

type IncomeDeductionDocument = {
  label: string;
  normalizedLabel: string;
  kind: IncomeDeductionKind;
  payer: IncomeDeductionPayer;
  amountMinorUnits: number;
};

type TransactionSplitDocument = {
  categoryId: ObjectId;
  amountMinorUnits: number;
  note: string | null;
};

type BudgetDocument = {
  _id: ObjectId;
  ownerId: string;
  categoryId: ObjectId;
  currency: string;
  monthlyLimitMinorUnits: number;
  createdAt: Date;
  updatedAt: Date;
  schemaVersion: 1;
};

type PaycheckTemplateDocument = {
  _id: ObjectId;
  ownerId: string;
  name: string;
  normalizedName: string;
  accountId: ObjectId;
  categoryId: ObjectId;
  currency: string;
  netAmountMinorUnits: number;
  grossAmountMinorUnits: number | null;
  incomeDeductions: IncomeDeductionDocument[] | null;
  description: string;
  createdAt: Date;
  updatedAt: Date;
  schemaVersion: 1;
};

type TransactionDocument = {
  _id: ObjectId;
  ownerId: string;
  type: 'income' | 'expense' | 'transfer' | 'refund' | 'loan-payment' | 'card-payment';
  idempotencyKey: string;
  idempotencyFingerprint: string;
  accountId: ObjectId;
  destinationAccountId: ObjectId | null;
  categoryId: ObjectId | null;
  merchantId?: ObjectId | null;
  splits?: TransactionSplitDocument[] | null;
  refundOfTransactionId: ObjectId | null;
  refundedMinorUnits: number;
  recurringScheduleId: ObjectId | null;
  recurringDueDate: Date | null;
  loanId: ObjectId | null;
  principalMinorUnits: number;
  interestMinorUnits: number;
  amountMinorUnits: number;
  grossAmountMinorUnits?: number | null;
  incomeDeductions?: IncomeDeductionDocument[] | null;
  currency: string;
  description: string;
  notes: string;
  flag?: TransactionFlag | null;
  tags?: string[] | null;
  paymentMethod?: PaymentMethod | null;
  transactionDate: Date;
  voidedAt?: Date | null;
  voidReason?: string | null;
  createdAt: Date;
  updatedAt?: Date | null;
  schemaVersion: 1;
};

type TransactionReceiptDocument = {
  _id: ObjectId;
  ownerId: string;
  transactionId: ObjectId;
  storageKey: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  uploadedBy: string;
  createdAt: Date;
  schemaVersion: 1;
};

type TransactionAuditDocument = {
  _id: ObjectId;
  ownerId: string;
  transactionId: ObjectId;
  action: TransactionAuditAction;
  actorId: string;
  actorName: string;
  summary: string;
  changes: TransactionAuditChange[];
  createdAt: Date;
  schemaVersion: 1;
};

export type AuditActor = {
  id: string;
  name?: string;
};

const notRecycledAccountFilter: Document = {
  $or: [{ recycledAt: null }, { recycledAt: { $exists: false } }],
};

const notVoidedTransactionFilter: Document = {
  $or: [{ voidedAt: null }, { voidedAt: { $exists: false } }],
};

type LoanDocument = {
  _id: ObjectId;
  ownerId: string;
  name: string;
  lender: string;
  type: LoanRecord['type'];
  currency: string;
  originalPrincipalMinorUnits: number;
  outstandingPrincipalMinorUnits: number;
  annualRateBasisPoints: number | null;
  termMonths: number | null;
  paymentDayOfMonth: number;
  interestMethod: LoanInterestMethod;
  originationDate: Date;
  nextPaymentDate: Date;
  status: LoanStatus;
  idempotencyKey: string;
  idempotencyFingerprint: string;
  createdAt: Date;
  updatedAt: Date;
  schemaVersion: 1;
};

type RecurringScheduleDocument = {
  _id: ObjectId;
  ownerId: string;
  name: string;
  type: 'income' | 'expense';
  accountId: ObjectId;
  categoryId: ObjectId;
  amountMinorUnits: number;
  currency: string;
  cadence: 'weekly' | 'biweekly' | 'monthly' | 'quarterly' | 'yearly';
  startDate: Date;
  nextDueDate: Date;
  lastPaidDate: Date | null;
  anchorDay: number;
  anchorMonth: number;
  status: 'active' | 'paused';
  autoPost?: boolean;
  idempotencyKey: string;
  idempotencyFingerprint: string;
  createdAt: Date;
  updatedAt: Date;
  schemaVersion: 1;
};

function accountCollection(db: Db): Collection<AccountDocument> {
  return db.collection<AccountDocument>('accounts');
}

function categoryCollection(db: Db): Collection<CategoryDocument> {
  return db.collection<CategoryDocument>('categories');
}

function merchantCollection(db: Db): Collection<MerchantDocument> {
  return db.collection<MerchantDocument>('merchants');
}

function transactionCollection(db: Db): Collection<TransactionDocument> {
  return db.collection<TransactionDocument>('transactions');
}

function loanCollection(db: Db): Collection<LoanDocument> {
  return db.collection<LoanDocument>('loans');
}

function receiptCollection(db: Db): Collection<TransactionReceiptDocument> {
  return db.collection<TransactionReceiptDocument>('transaction_receipts');
}

function auditLogCollection(db: Db): Collection<TransactionAuditDocument> {
  return db.collection<TransactionAuditDocument>('transaction_audit_logs');
}

function budgetCollection(db: Db): Collection<BudgetDocument> {
  return db.collection<BudgetDocument>('budgets');
}

function paycheckTemplateCollection(db: Db): Collection<PaycheckTemplateDocument> {
  return db.collection<PaycheckTemplateDocument>('paycheck_templates');
}

async function recordTransactionAudit(
  db: Db,
  input: {
    ownerId: string;
    transactionId: ObjectId;
    action: TransactionAuditAction;
    actor?: AuditActor;
    summary: string;
    changes: TransactionAuditChange[];
    createdAt?: Date;
  },
  session?: ClientSession,
): Promise<void> {
  await auditLogCollection(db).insertOne(
    {
      _id: new ObjectId(),
      ownerId: input.ownerId,
      transactionId: input.transactionId,
      action: input.action,
      actorId: input.actor?.id || input.ownerId,
      actorName: input.actor?.name?.trim() || 'Account owner',
      summary: input.summary.slice(0, 240),
      changes: input.changes,
      createdAt: input.createdAt ?? new Date(),
      schemaVersion: 1,
    },
    session ? { session } : undefined,
  );
}

function transactionFingerprint(input: CreateTransactionInput): string {
  const request = {
    type: input.type,
    accountId: input.accountId,
    destinationAccountId: input.destinationAccountId ?? null,
    categoryId: input.categoryId ?? null,
    merchantId: input.merchantId ?? null,
    merchantName: input.merchantName ?? null,
    splits: input.splits ?? null,
    amount: input.amount,
    grossAmount: input.grossAmount ?? null,
    incomeDeductions: input.incomeDeductions ?? null,
    description: input.description,
    notes: input.notes,
    transactionDate: input.transactionDate.toISOString(),
  };
  return createHash('sha256').update(JSON.stringify(request)).digest('hex');
}

async function database(): Promise<Db> {
  const db = await getDatabase();
  await applyFinanceMigrations(db);
  return db;
}

function utcToday(): Date {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

function rejectFutureLedgerDate(date: Date, label: string): void {
  const endOfTodayUtc = new Date(utcToday().getTime() + 86_400_000 - 1);
  if (date > endOfTodayUtc) throw new InputValidationError(`${label} cannot be in the future.`);
}

function formatUtcTime(date: Date): string | null {
  const hh = date.getUTCHours();
  const mm = date.getUTCMinutes();
  const ss = date.getUTCSeconds();
  if (hh === 0 && mm === 0 && ss === 0) return null;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

function rateBasisPoints(value: string): number | null {
  if (!value) return null;
  const [whole, fraction = ''] = value.split('.');
  return Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
}

function loanFingerprint(input: CreateLoanInput): string {
  return createHash('sha256')
    .update(
      JSON.stringify({
        ...input,
        originationDate: input.originationDate.toISOString(),
        firstPaymentDate: input.firstPaymentDate.toISOString(),
      }),
    )
    .digest('hex');
}

function loanRecord(document: LoanDocument, totalInterestPaidMinorUnits = 0): LoanRecord {
  return {
    id: document._id.toHexString(),
    name: document.name,
    lender: document.lender,
    type: document.type,
    currency: document.currency,
    originalPrincipalMinorUnits: document.originalPrincipalMinorUnits,
    outstandingPrincipalMinorUnits: document.outstandingPrincipalMinorUnits,
    annualRateBasisPoints: document.annualRateBasisPoints,
    termMonths: document.termMonths,
    paymentDayOfMonth: document.paymentDayOfMonth,
    estimatedMonthlyPaymentMinorUnits:
      document.interestMethod === 'fixed-apr' &&
      document.annualRateBasisPoints !== null &&
      document.termMonths !== null
        ? calculateEstimatedMonthlyPaymentMinorUnits(
            document.originalPrincipalMinorUnits,
            document.annualRateBasisPoints,
            document.termMonths,
          )
        : null,
    interestMethod: document.interestMethod,
    originationDate: dateOnly(document.originationDate),
    nextPaymentDate: dateOnly(document.nextPaymentDate),
    totalInterestPaidMinorUnits,
    status: document.status,
    createdAt: document.createdAt.toISOString(),
    updatedAt: document.updatedAt.toISOString(),
    schemaVersion: document.schemaVersion,
  };
}

export async function listLoans(ownerId: string): Promise<LoanRecord[]> {
  const db = await database();
  const documents = await loanCollection(db)
    .find({ ownerId })
    .sort({ status: 1, updatedAt: -1 })
    .toArray();
  if (!documents.length) return [];
  const interestTotals = await transactionCollection(db)
    .aggregate<{ _id: ObjectId; total: number }>([
      {
        $match: {
          ownerId,
          type: 'loan-payment',
          loanId: { $in: documents.map((loan) => loan._id) },
        },
      },
      { $group: { _id: '$loanId', total: { $sum: '$interestMinorUnits' } } },
    ])
    .toArray();
  const totalByLoan = new Map(
    interestTotals.map((entry) => [entry._id.toHexString(), entry.total]),
  );
  return documents.map((document) =>
    loanRecord(document, totalByLoan.get(document._id.toHexString()) ?? 0),
  );
}

export async function createLoan(
  ownerId: string,
  input: CreateLoanInput,
  idempotencyKey: string,
): Promise<LoanRecord> {
  const db = await database();
  const collection = loanCollection(db);
  const fingerprint = loanFingerprint(input);
  const existing = await collection.findOne({ ownerId, idempotencyKey });
  if (existing) {
    if (existing.idempotencyFingerprint !== fingerprint) {
      throw new InputValidationError(
        'This request key was already used with different loan details. Close the form and start again.',
      );
    }
    return (await listLoans(ownerId)).find((loan) => loan.id === existing._id.toHexString())!;
  }

  const principalMinorUnits = parsePositiveMoneyInput(input.principal, input.currency);
  const now = new Date();
  const document: LoanDocument = {
    _id: new ObjectId(),
    ownerId,
    name: input.name,
    lender: input.lender,
    type: input.type,
    currency: input.currency,
    originalPrincipalMinorUnits: principalMinorUnits,
    outstandingPrincipalMinorUnits: principalMinorUnits,
    annualRateBasisPoints: rateBasisPoints(input.annualRatePercent),
    termMonths: input.termMonths,
    paymentDayOfMonth: input.firstPaymentDate.getUTCDate(),
    interestMethod: input.interestMethod,
    originationDate: input.originationDate,
    nextPaymentDate: input.firstPaymentDate,
    status: 'active',
    idempotencyKey,
    idempotencyFingerprint: fingerprint,
    createdAt: now,
    updatedAt: now,
    schemaVersion: 1,
  };
  try {
    await collection.insertOne(document);
  } catch (error) {
    if ((error as { code?: number }).code !== 11000) throw error;
    const duplicate = await collection.findOne({ ownerId, idempotencyKey });
    if (!duplicate) throw error;
    if (duplicate.idempotencyFingerprint !== fingerprint) {
      throw new InputValidationError(
        'This request key was already used with different loan details. Close the form and start again.',
      );
    }
    return (await listLoans(ownerId)).find((loan) => loan.id === duplicate._id.toHexString())!;
  }
  return loanRecord(document);
}

function loanPaymentFingerprint(loanId: string, input: CreateLoanPaymentInput): string {
  return createHash('sha256')
    .update(
      JSON.stringify({
        loanId,
        accountId: input.accountId,
        amount: input.amount,
        interestAmount: input.interestAmount ?? null,
        description: input.description,
        notes: input.notes,
        transactionDate: input.transactionDate.toISOString(),
      }),
    )
    .digest('hex');
}

export async function createLoanPayment(
  ownerId: string,
  loanId: string,
  input: CreateLoanPaymentInput,
  idempotencyKey: string,
  actor?: AuditActor,
): Promise<TransactionRecord> {
  if (!ObjectId.isValid(loanId)) throw new InputValidationError('Choose a valid loan.');
  if (!ObjectId.isValid(input.accountId))
    throw new InputValidationError('Choose an active cash account.');

  const db = await database();
  const transactions = transactionCollection(db);
  const loanObjectId = new ObjectId(loanId);
  const fingerprint = loanPaymentFingerprint(loanId, input);
  const existing = await transactions.findOne({ ownerId, idempotencyKey });
  if (existing) {
    if (existing.idempotencyFingerprint !== fingerprint) {
      throw new InputValidationError(
        'This request key was already used with different payment details. Close the form and start again.',
      );
    }
    return (await populateTransactionRecords(db, ownerId, [existing]))[0];
  }

  const session: ClientSession = (await getMongoClient()).startSession();
  let document: TransactionDocument | undefined;
  try {
    await session.withTransaction(async () => {
      document = undefined;
      const duplicate = await transactions.findOne({ ownerId, idempotencyKey }, { session });
      if (duplicate) {
        if (duplicate.idempotencyFingerprint !== fingerprint) {
          throw new InputValidationError(
            'This request key was already used with different payment details. Close the form and start again.',
          );
        }
        document = duplicate;
        return;
      }

      const loan = await loanCollection(db).findOne(
        { _id: loanObjectId, ownerId, status: 'active' },
        { session },
      );
      if (!loan) throw new InputValidationError('Choose an active loan.');
      if (input.transactionDate < loan.originationDate) {
        throw new InputValidationError(
          'Payment date must be on or after the loan origination date.',
        );
      }
      rejectFutureLedgerDate(input.transactionDate, 'Payment date');
      const account = await accountCollection(db).findOne(
        {
          _id: new ObjectId(input.accountId),
          ownerId,
          archived: false,
          ...notRecycledAccountFilter,
        },
        { session },
      );
      if (!account) throw new InputValidationError('Choose an active account.');
      if (account.type === 'credit-card') {
        throw new InputValidationError(
          'Loan payments cannot be funded from a credit card account.',
        );
      }
      if (account.currency !== loan.currency) {
        throw new InputValidationError('The payment account must use the loan currency.');
      }

      const newerPayment = await transactions.findOne(
        {
          ownerId,
          type: 'loan-payment',
          loanId: loan._id,
          transactionDate: { $gt: input.transactionDate },
        },
        { session, projection: { _id: 1 } },
      );
      if (newerPayment) {
        throw new InputValidationError(
          'Loan payments must be recorded in date order. Record the payment on or after the latest payment date.',
        );
      }

      const amountMinorUnits = parsePositiveMoneyInput(input.amount, loan.currency);
      let interestMinorUnits: number;
      if (loan.interestMethod === 'fixed-apr') {
        if (loan.annualRateBasisPoints === null) {
          throw new Error('Fixed APR loan is missing its annual rate.');
        }
        interestMinorUnits = calculateMonthlyInterestMinorUnits(
          loan.outstandingPrincipalMinorUnits,
          loan.annualRateBasisPoints,
        );
      } else {
        if (!input.interestAmount) {
          throw new InputValidationError('Enter the interest amount from the lender statement.');
        }
        interestMinorUnits = parseMoneyInput(input.interestAmount, loan.currency);
        if (interestMinorUnits < 0) {
          throw new InputValidationError('Interest amount must not be negative.');
        }
      }

      let allocation: { principalMinorUnits: number; interestMinorUnits: number };
      try {
        allocation = allocateLoanPayment(
          amountMinorUnits,
          interestMinorUnits,
          loan.outstandingPrincipalMinorUnits,
        );
      } catch (error) {
        if (error instanceof RangeError) throw new InputValidationError(error.message);
        throw error;
      }

      let nextPaymentDate = loan.nextPaymentDate;
      let scheduleSteps = 0;
      do {
        nextPaymentDate = nextOccurrenceDate(nextPaymentDate, 'monthly', loan.paymentDayOfMonth);
        scheduleSteps += 1;
        if (scheduleSteps > 1_200) {
          throw new InputValidationError('Payment date is too far in the future.');
        }
      } while (nextPaymentDate <= input.transactionDate);
      const outstandingPrincipalMinorUnits =
        loan.outstandingPrincipalMinorUnits - allocation.principalMinorUnits;
      const updatedLoan = await loanCollection(db).updateOne(
        {
          _id: loan._id,
          ownerId,
          status: 'active',
          outstandingPrincipalMinorUnits: loan.outstandingPrincipalMinorUnits,
        },
        {
          $set: {
            outstandingPrincipalMinorUnits,
            nextPaymentDate,
            status: outstandingPrincipalMinorUnits === 0 ? 'paid-off' : 'active',
            updatedAt: new Date(),
          },
        },
        { session },
      );
      if (updatedLoan.matchedCount !== 1) {
        throw new InputValidationError('This loan changed while you were recording the payment.');
      }

      const payment: TransactionDocument = {
        _id: new ObjectId(),
        ownerId,
        type: 'loan-payment',
        idempotencyKey,
        idempotencyFingerprint: fingerprint,
        accountId: account._id,
        destinationAccountId: null,
        categoryId: null,
        refundOfTransactionId: null,
        refundedMinorUnits: 0,
        recurringScheduleId: null,
        recurringDueDate: null,
        loanId: loan._id,
        principalMinorUnits: allocation.principalMinorUnits,
        interestMinorUnits: allocation.interestMinorUnits,
        amountMinorUnits,
        currency: loan.currency,
        description: input.description,
        notes: input.notes,
        transactionDate: input.transactionDate,
        createdAt: new Date(),
        schemaVersion: 1,
      };
      await transactions.insertOne(payment, { session });
      await recordTransactionAudit(
        db,
        {
          ownerId,
          transactionId: payment._id,
          action: 'created',
          actor,
          summary: `Recorded loan payment for ${loan.name}`,
          changes: [
            { field: 'Amount', before: null, after: formatMoney(amountMinorUnits, loan.currency) },
            {
              field: 'Principal / Interest',
              before: null,
              after: `${formatMoney(allocation.principalMinorUnits, loan.currency)} / ${formatMoney(allocation.interestMinorUnits, loan.currency)}`,
            },
            { field: 'Account', before: null, after: account.name },
            { field: 'Date', before: null, after: dateOnly(input.transactionDate) },
          ],
          createdAt: payment.createdAt,
        },
        session,
      );
      document = payment;
    });
  } catch (error) {
    if ((error as { code?: number }).code !== 11000) throw error;
    const duplicate = await transactions.findOne({ ownerId, idempotencyKey });
    if (!duplicate) throw error;
    if (duplicate.idempotencyFingerprint !== fingerprint) {
      throw new InputValidationError(
        'This request key was already used with different payment details. Close the form and start again.',
      );
    }
    document = duplicate;
  } finally {
    await session.endSession();
  }

  if (!document) throw new Error('Loan payment completed without a ledger entry.');
  return (await populateTransactionRecords(db, ownerId, [document]))[0];
}

export async function listLoanPayments(
  ownerId: string,
  loanId: string,
): Promise<TransactionRecord[]> {
  if (!ObjectId.isValid(loanId)) return [];
  const db = await database();
  const documents = await transactionCollection(db)
    .find({ ownerId, type: 'loan-payment', loanId: new ObjectId(loanId) })
    .sort({ transactionDate: -1, _id: -1 })
    .limit(100)
    .toArray();
  return populateTransactionRecords(db, ownerId, documents);
}

async function seedDefaultCategories(db: Db, ownerId: string): Promise<void> {
  const collection = categoryCollection(db);
  const now = new Date();
  try {
    await collection.bulkWrite(
      defaultCategories.map((category) => ({
        updateOne: {
          filter: {
            ownerId,
            defaultKey: `${category.type}:${normalizeName(category.name)}`,
          },
          update: {
            $setOnInsert: {
              ownerId,
              ...category,
              defaultKey: `${category.type}:${normalizeName(category.name)}`,
              normalizedName: normalizeName(category.name),
              isDefault: true,
              archived: false,
              createdAt: now,
              updatedAt: now,
              schemaVersion: 1,
            },
          },
          upsert: true,
        },
      })),
      { ordered: false },
    );
  } catch (error) {
    if ((error as { code?: number }).code !== 11000) throw error;
  }
}

async function hydrateAccountRecords(
  db: Db,
  ownerId: string,
  documents: AccountDocument[],
): Promise<AccountRecord[]> {
  if (documents.length === 0) return [];
  const cutoffEntries = documents
    .filter((doc) => doc.openingBalanceDate instanceof Date)
    .map((doc) => ({ accountId: doc._id, cutoff: doc.openingBalanceDate }));

  const effectiveDeltaExpr =
    cutoffEntries.length > 0
      ? {
          $let: {
            vars: {
              matched: {
                $arrayElemAt: [
                  {
                    $filter: {
                      input: cutoffEntries,
                      as: 'c',
                      cond: { $eq: ['$$c.accountId', '$effects.accountId'] },
                    },
                  },
                  0,
                ],
              },
            },
            in: {
              $cond: [
                {
                  $and: [
                    { $ne: [{ $ifNull: ['$$matched.cutoff', null] }, null] },
                    { $lt: ['$transactionDate', '$$matched.cutoff'] },
                  ],
                },
                0,
                '$effects.delta',
              ],
            },
          },
        }
      : '$effects.delta';

  const movements = await transactionCollection(db)
    .aggregate<{ _id: ObjectId; netMinorUnits: number; txCount: number }>([
      { $match: { ownerId, ...notVoidedTransactionFilter } },
      {
        $project: {
          transactionDate: 1,
          effects: [
            {
              accountId: '$accountId',
              delta: {
                $cond: [
                  { $in: ['$type', ['income', 'refund', 'card-payment']] },
                  '$amountMinorUnits',
                  { $multiply: ['$amountMinorUnits', -1] },
                ],
              },
              count: 1,
            },
            {
              accountId: '$destinationAccountId',
              delta: { $cond: [{ $eq: ['$type', 'transfer'] }, '$amountMinorUnits', 0] },
              count: { $cond: [{ $eq: ['$type', 'transfer'] }, 1, 0] },
            },
          ],
        },
      },
      { $unwind: '$effects' },
      { $match: { 'effects.accountId': { $ne: null } } },
      {
        $group: {
          _id: '$effects.accountId',
          netMinorUnits: { $sum: effectiveDeltaExpr },
          txCount: { $sum: '$effects.count' },
        },
      },
    ])
    .toArray();
  const statsByAccount = new Map(
    movements.map(({ _id, netMinorUnits, txCount }) => [
      _id.toHexString(),
      { netMinorUnits, txCount },
    ]),
  );
  return documents.map((document) => {
    const stats = statsByAccount.get(document._id.toHexString());
    const currentBalanceMinorUnits =
      document.openingBalanceMinorUnits + (stats?.netMinorUnits ?? 0);
    if (!Number.isSafeInteger(currentBalanceMinorUnits)) {
      throw new Error(
        `Account balance exceeds the supported precision for account ${document._id}.`,
      );
    }
    return {
      id: document._id.toHexString(),
      name: document.name,
      institution: document.institution,
      type: document.type,
      currency: document.currency,
      openingBalanceMinorUnits: document.openingBalanceMinorUnits,
      openingBalanceDate: document.openingBalanceDate
        ? dateOnly(document.openingBalanceDate)
        : null,
      currentBalanceMinorUnits,
      creditLimitMinorUnits: document.creditLimitMinorUnits ?? null,
      statementClosingDay: document.statementClosingDay ?? null,
      paymentDueDay: document.paymentDueDay ?? null,
      archived: document.archived,
      recycledAt: document.recycledAt ? document.recycledAt.toISOString() : null,
      transactionCount: stats?.txCount ?? 0,
      createdAt: document.createdAt.toISOString(),
      updatedAt: document.updatedAt.toISOString(),
      schemaVersion: document.schemaVersion,
    };
  });
}

export async function listAccounts(
  ownerId: string,
  includeArchived = false,
): Promise<AccountRecord[]> {
  const db = await database();
  const query: Document = { ownerId, ...notRecycledAccountFilter };
  if (!includeArchived) query.archived = false;
  const documents = await accountCollection(db)
    .find(query)
    .sort({ archived: 1, updatedAt: -1 })
    .toArray();
  return hydrateAccountRecords(db, ownerId, documents);
}

export async function listRecycledAccounts(ownerId: string): Promise<AccountRecord[]> {
  const db = await database();
  const documents = await accountCollection(db)
    .find({ ownerId, recycledAt: { $type: 'date' } })
    .sort({ recycledAt: -1 })
    .toArray();
  return hydrateAccountRecords(db, ownerId, documents);
}

export async function getAccountDetail(
  ownerId: string,
  id: string,
): Promise<AccountDetailSummary | null> {
  if (!ObjectId.isValid(id)) return null;
  const db = await database();
  const accountId = new ObjectId(id);
  const document = await accountCollection(db).findOne({ _id: accountId, ownerId });
  if (!document) return null;
  const [hydrated] = await hydrateAccountRecords(db, ownerId, [document]);
  const [flowSummary] = await transactionCollection(db)
    .aggregate<{ inflow: number; outflow: number }>([
      {
        $match: {
          ownerId,
          $and: [
            { $or: [{ accountId }, { destinationAccountId: accountId }] },
            notVoidedTransactionFilter,
          ],
        },
      },
      {
        $project: {
          inflow: {
            $cond: [
              {
                $or: [
                  {
                    $and: [
                      { $eq: ['$accountId', accountId] },
                      { $in: ['$type', ['income', 'refund', 'card-payment']] },
                    ],
                  },
                  {
                    $and: [
                      { $eq: ['$destinationAccountId', accountId] },
                      { $eq: ['$type', 'transfer'] },
                    ],
                  },
                ],
              },
              '$amountMinorUnits',
              0,
            ],
          },
          outflow: {
            $cond: [
              {
                $and: [
                  { $eq: ['$accountId', accountId] },
                  { $in: ['$type', ['expense', 'transfer', 'loan-payment']] },
                ],
              },
              '$amountMinorUnits',
              0,
            ],
          },
        },
      },
      {
        $group: {
          _id: null,
          inflow: { $sum: '$inflow' },
          outflow: { $sum: '$outflow' },
        },
      },
    ])
    .toArray();

  return {
    account: hydrated,
    totalInflowMinorUnits: flowSummary?.inflow ?? 0,
    totalOutflowMinorUnits: flowSummary?.outflow ?? 0,
    transactionCount: hydrated.transactionCount,
  };
}

export async function createAccount(
  ownerId: string,
  input: CreateAccountInput,
): Promise<AccountRecord> {
  const db = await database();
  const now = new Date();
  const { expectedClosingMinorUnits, ...accountFields } = input;
  const document: AccountDocument = {
    _id: new ObjectId(),
    ownerId,
    ...accountFields,
    openingBalanceDate: input.openingBalanceDate ?? null,
    creditLimitMinorUnits: input.creditLimitMinorUnits ?? null,
    statementClosingDay: input.statementClosingDay ?? null,
    paymentDueDay: input.paymentDueDay ?? null,
    normalizedName: normalizeName(input.name),
    archived: false,
    recycledAt: null,
    createdAt: now,
    updatedAt: now,
    schemaVersion: 1 as const,
  };
  await accountCollection(db).insertOne(document);
  if (expectedClosingMinorUnits !== undefined && expectedClosingMinorUnits !== null) {
    const anchorDate = input.openingBalanceDate ?? now;
    const yearMonth = dateOnly(anchorDate).slice(0, 7);
    await db.collection('account_month_reconciliations').insertOne({
      _id: new ObjectId(),
      ownerId,
      accountId: document._id,
      yearMonth,
      status: 'open',
      expectedOpeningMinorUnits: input.openingBalanceMinorUnits,
      expectedClosingMinorUnits,
      anchorDateTime: dateOnly(anchorDate),
      notes: 'Initial account balance checkpoint',
      markedDoneAt: null,
      createdAt: now,
      updatedAt: now,
      schemaVersion: 1 as const,
    });
  }
  return {
    id: document._id.toHexString(),
    name: input.name,
    institution: input.institution,
    type: input.type,
    currency: input.currency,
    openingBalanceMinorUnits: input.openingBalanceMinorUnits,
    openingBalanceDate: document.openingBalanceDate ? dateOnly(document.openingBalanceDate) : null,
    currentBalanceMinorUnits: input.openingBalanceMinorUnits,
    creditLimitMinorUnits: document.creditLimitMinorUnits ?? null,
    statementClosingDay: document.statementClosingDay ?? null,
    paymentDueDay: document.paymentDueDay ?? null,
    archived: false,
    recycledAt: null,
    transactionCount: 0,
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
    schemaVersion: 1,
  };
}

export async function updateAccount(
  ownerId: string,
  id: string,
  patch: UpdateAccountInput,
): Promise<AccountRecord | null> {
  if (!ObjectId.isValid(id)) return null;
  const db = await database();
  const accountId = new ObjectId(id);
  const current = await accountCollection(db).findOne({
    _id: accountId,
    ownerId,
    ...notRecycledAccountFilter,
  });
  if (!current) return null;
  const set: Document = { updatedAt: new Date() };
  if (patch.name !== undefined) {
    set.name = patch.name;
    set.normalizedName = normalizeName(patch.name);
  }
  if (patch.institution !== undefined) set.institution = patch.institution;
  if (patch.type !== undefined) set.type = patch.type;
  if (patch.openingBalanceMinorUnits !== undefined) {
    const effectiveType = patch.type ?? current.type;
    set.openingBalanceMinorUnits =
      effectiveType === 'credit-card'
        ? -Math.abs(patch.openingBalanceMinorUnits)
        : patch.openingBalanceMinorUnits;
  }
  if (patch.openingBalanceDate !== undefined) {
    set.openingBalanceDate = patch.openingBalanceDate;
  }
  if (patch.creditLimitMinorUnits !== undefined) {
    set.creditLimitMinorUnits = patch.creditLimitMinorUnits;
  }
  if (patch.statementClosingDay !== undefined) {
    set.statementClosingDay = patch.statementClosingDay;
  }
  if (patch.paymentDueDay !== undefined) {
    set.paymentDueDay = patch.paymentDueDay;
  }
  await accountCollection(db).updateOne({ _id: accountId, ownerId }, { $set: set });
  const updated = await accountCollection(db).findOne({ _id: accountId, ownerId });
  if (!updated) return null;
  return (await hydrateAccountRecords(db, ownerId, [updated]))[0];
}

export async function setAccountArchived(
  ownerId: string,
  id: string,
  archived: boolean,
): Promise<boolean> {
  if (!ObjectId.isValid(id)) return false;
  const db = await database();
  const accountId = new ObjectId(id);
  const existing = await accountCollection(db).findOne({
    _id: accountId,
    ownerId,
    ...notRecycledAccountFilter,
  });
  if (!existing) return false;
  if (archived) {
    const [hydrated] = await hydrateAccountRecords(db, ownerId, [existing]);
    if (hydrated.currentBalanceMinorUnits !== 0) {
      throw new ConflictError(
        'Only accounts with a zero balance can be archived. Zero out the balance before archiving.',
      );
    }
  }
  const result = await accountCollection(db).updateOne(
    { _id: accountId, ownerId, ...notRecycledAccountFilter },
    { $set: { archived, updatedAt: new Date() } },
  );
  return result.matchedCount === 1;
}

export async function moveAccountToRecycleBin(ownerId: string, id: string): Promise<boolean> {
  if (!ObjectId.isValid(id)) return false;
  const db = await database();
  const accountId = new ObjectId(id);
  const existing = await accountCollection(db).findOne({
    _id: accountId,
    ownerId,
    ...notRecycledAccountFilter,
  });
  if (!existing) return false;
  const [hydrated, scheduleCount] = await Promise.all([
    hydrateAccountRecords(db, ownerId, [existing]).then((rows) => rows[0]),
    db.collection('recurring_schedules').countDocuments({ ownerId, accountId }),
  ]);
  if (hydrated.transactionCount > 0 || scheduleCount > 0) {
    throw new ConflictError(
      'Accounts with transactions or recurring schedules cannot be deleted. Archive this account once its balance is zero instead.',
    );
  }
  if (hydrated.currentBalanceMinorUnits !== 0) {
    throw new ConflictError(
      'Only accounts with a zero balance and no transactions can be moved to the recycle bin.',
    );
  }
  const now = new Date();
  const result = await accountCollection(db).updateOne(
    { _id: accountId, ownerId, ...notRecycledAccountFilter },
    { $set: { recycledAt: now, updatedAt: now } },
  );
  return result.matchedCount === 1;
}

export async function restoreAccountFromRecycleBin(ownerId: string, id: string): Promise<boolean> {
  if (!ObjectId.isValid(id)) return false;
  const db = await database();
  const result = await accountCollection(db).updateOne(
    { _id: new ObjectId(id), ownerId, recycledAt: { $type: 'date' } },
    { $set: { recycledAt: null, updatedAt: new Date() } },
  );
  return result.matchedCount === 1;
}

export async function permanentlyDeleteRecycledAccount(
  ownerId: string,
  id: string,
): Promise<boolean> {
  if (!ObjectId.isValid(id)) return false;
  const db = await database();
  const accountId = new ObjectId(id);
  const account = await accountCollection(db).findOne({ _id: accountId, ownerId });
  if (!account) return false;
  if (!account.recycledAt) {
    throw new ConflictError('Move this account to the recycle bin before permanently deleting it.');
  }
  const [transactionCount, scheduleCount] = await Promise.all([
    transactionCollection(db).countDocuments({
      ownerId,
      $or: [{ accountId }, { destinationAccountId: accountId }],
    }),
    db.collection('recurring_schedules').countDocuments({ ownerId, accountId }),
  ]);
  if (transactionCount > 0 || scheduleCount > 0) {
    throw new ConflictError(
      'Accounts with transactions or recurring schedules cannot be permanently deleted. Keep this account in the recycle bin or restore it.',
    );
  }
  const deleted = await accountCollection(db).deleteOne({
    _id: accountId,
    ownerId,
    recycledAt: { $type: 'date' },
  });
  return deleted.deletedCount === 1;
}

async function hydrateCategoryRecords(
  db: Db,
  ownerId: string,
  documents: CategoryDocument[],
): Promise<CategoryRecord[]> {
  if (documents.length === 0) return [];
  const ids = documents.map((document) => document._id);
  const [txCounts, scheduleCounts] = await Promise.all([
    transactionCollection(db)
      .aggregate<{ _id: ObjectId; count: number }>([
        { $match: { ownerId, categoryId: { $in: ids } } },
        { $group: { _id: '$categoryId', count: { $sum: 1 } } },
      ])
      .toArray(),
    db
      .collection('recurring_schedules')
      .aggregate<{ _id: ObjectId; count: number }>([
        { $match: { ownerId, categoryId: { $in: ids } } },
        { $group: { _id: '$categoryId', count: { $sum: 1 } } },
      ])
      .toArray(),
  ]);
  const counts = new Map<string, number>();
  for (const row of txCounts) counts.set(row._id.toHexString(), row.count);
  for (const row of scheduleCounts) {
    const key = row._id.toHexString();
    counts.set(key, (counts.get(key) ?? 0) + row.count);
  }
  return documents.map((document) => ({
    id: document._id.toHexString(),
    name: document.name,
    type: document.type,
    icon: document.icon,
    color: document.color,
    isDefault: document.isDefault,
    archived: document.archived,
    recycledAt: document.recycledAt ? document.recycledAt.toISOString() : null,
    transactionCount: counts.get(document._id.toHexString()) ?? 0,
    createdAt: document.createdAt.toISOString(),
    updatedAt: document.updatedAt.toISOString(),
    schemaVersion: document.schemaVersion,
  }));
}

export async function listCategories(
  ownerId: string,
  includeArchived = false,
): Promise<CategoryRecord[]> {
  const db = await database();
  await seedDefaultCategories(db, ownerId);
  const query: Document = { ownerId, ...notRecycledAccountFilter };
  if (!includeArchived) query.archived = false;
  const documents = await categoryCollection(db).find(query).sort({ type: 1, name: 1 }).toArray();
  return hydrateCategoryRecords(db, ownerId, documents);
}

export async function listRecycledCategories(ownerId: string): Promise<CategoryRecord[]> {
  const db = await database();
  const documents = await categoryCollection(db)
    .find({ ownerId, recycledAt: { $type: 'date' } })
    .sort({ recycledAt: -1 })
    .toArray();
  return hydrateCategoryRecords(db, ownerId, documents);
}

export async function createCategory(
  ownerId: string,
  input: CreateCategoryInput,
): Promise<CategoryRecord> {
  const db = await database();
  const now = new Date();
  const document: CategoryDocument = {
    _id: new ObjectId(),
    ownerId,
    ...input,
    normalizedName: normalizeName(input.name),
    isDefault: false,
    archived: false,
    recycledAt: null,
    createdAt: now,
    updatedAt: now,
    schemaVersion: 1 as const,
  };
  await categoryCollection(db).insertOne(document);
  return {
    id: document._id.toHexString(),
    ...input,
    isDefault: false,
    archived: false,
    recycledAt: null,
    transactionCount: 0,
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
    schemaVersion: 1,
  };
}

export async function moveCategoryToRecycleBin(ownerId: string, id: string): Promise<boolean> {
  if (!ObjectId.isValid(id)) return false;
  const db = await database();
  const categoryId = new ObjectId(id);
  const category = await categoryCollection(db).findOne({
    _id: categoryId,
    ownerId,
    ...notRecycledAccountFilter,
  });
  if (!category) return false;
  if (category.isDefault) {
    throw new ConflictError('Default categories cannot be deleted. Archive this category instead.');
  }
  const [txCount, scheduleCount] = await Promise.all([
    transactionCollection(db).countDocuments({ ownerId, categoryId }),
    db.collection('recurring_schedules').countDocuments({ ownerId, categoryId }),
  ]);
  if (txCount > 0 || scheduleCount > 0) {
    throw new ConflictError(
      'Categories with transactions or recurring schedules cannot be deleted. Archive this category instead.',
    );
  }
  const now = new Date();
  const result = await categoryCollection(db).updateOne(
    { _id: categoryId, ownerId, ...notRecycledAccountFilter },
    { $set: { recycledAt: now, updatedAt: now } },
  );
  return result.matchedCount === 1;
}

export async function restoreCategoryFromRecycleBin(ownerId: string, id: string): Promise<boolean> {
  if (!ObjectId.isValid(id)) return false;
  const db = await database();
  const result = await categoryCollection(db).updateOne(
    { _id: new ObjectId(id), ownerId, recycledAt: { $type: 'date' } },
    { $set: { recycledAt: null, updatedAt: new Date() } },
  );
  return result.matchedCount === 1;
}

export async function permanentlyDeleteRecycledCategory(
  ownerId: string,
  id: string,
): Promise<boolean> {
  if (!ObjectId.isValid(id)) return false;
  const db = await database();
  const categoryId = new ObjectId(id);
  const category = await categoryCollection(db).findOne({ _id: categoryId, ownerId });
  if (!category) return false;
  if (!category.recycledAt) {
    throw new ConflictError(
      'Move this category to the recycle bin before permanently deleting it.',
    );
  }
  if (category.isDefault) {
    throw new ConflictError('Default categories cannot be permanently deleted.');
  }
  const [txCount, scheduleCount] = await Promise.all([
    transactionCollection(db).countDocuments({ ownerId, categoryId }),
    db.collection('recurring_schedules').countDocuments({ ownerId, categoryId }),
  ]);
  if (txCount > 0 || scheduleCount > 0) {
    throw new ConflictError(
      'Categories with transactions or recurring schedules cannot be permanently deleted. Restore or archive this category instead.',
    );
  }
  const deleted = await categoryCollection(db).deleteOne({
    _id: categoryId,
    ownerId,
    recycledAt: { $type: 'date' },
  });
  return deleted.deletedCount === 1;
}

async function seedDefaultMerchants(db: Db, ownerId: string): Promise<void> {
  const collection = merchantCollection(db);
  const now = new Date();
  try {
    await collection.updateOne(
      { ownerId, defaultKey: 'default:other' },
      {
        $setOnInsert: {
          ownerId,
          name: 'Other',
          normalizedName: normalizeName('Other'),
          isDefault: true,
          defaultKey: 'default:other',
          archived: false,
          recycledAt: null,
          createdAt: now,
          updatedAt: now,
          schemaVersion: 1,
        },
      },
      { upsert: true },
    );
  } catch (error) {
    if ((error as { code?: number }).code !== 11000) throw error;
  }
}

async function hydrateMerchantRecords(
  db: Db,
  ownerId: string,
  documents: MerchantDocument[],
): Promise<MerchantRecord[]> {
  if (documents.length === 0) return [];
  const ids = documents.map((document) => document._id);
  const txCounts = await transactionCollection(db)
    .aggregate<{ _id: ObjectId; count: number }>([
      { $match: { ownerId, merchantId: { $in: ids } } },
      { $group: { _id: '$merchantId', count: { $sum: 1 } } },
    ])
    .toArray();
  const counts = new Map(txCounts.map((row) => [row._id.toHexString(), row.count]));
  return documents.map((document) => ({
    id: document._id.toHexString(),
    name: document.name,
    isDefault: document.isDefault,
    archived: document.archived,
    recycledAt: document.recycledAt ? document.recycledAt.toISOString() : null,
    transactionCount: counts.get(document._id.toHexString()) ?? 0,
    createdAt: document.createdAt.toISOString(),
    updatedAt: document.updatedAt.toISOString(),
    schemaVersion: document.schemaVersion,
  }));
}

export async function listMerchants(
  ownerId: string,
  includeArchived = false,
): Promise<MerchantRecord[]> {
  const db = await database();
  await seedDefaultMerchants(db, ownerId);
  const query: Document = { ownerId, ...notRecycledAccountFilter };
  if (!includeArchived) query.archived = false;
  const documents = await merchantCollection(db)
    .find(query)
    .sort({ isDefault: 1, archived: 1, name: 1 })
    .toArray();
  return hydrateMerchantRecords(db, ownerId, documents);
}

export async function listRecycledMerchants(ownerId: string): Promise<MerchantRecord[]> {
  const db = await database();
  const documents = await merchantCollection(db)
    .find({ ownerId, recycledAt: { $type: 'date' } })
    .sort({ recycledAt: -1 })
    .toArray();
  return hydrateMerchantRecords(db, ownerId, documents);
}

export async function createMerchant(
  ownerId: string,
  input: CreateMerchantInput,
): Promise<MerchantRecord> {
  const db = await database();
  await seedDefaultMerchants(db, ownerId);
  const now = new Date();
  const document: MerchantDocument = {
    _id: new ObjectId(),
    ownerId,
    name: input.name,
    normalizedName: normalizeName(input.name),
    isDefault: false,
    archived: false,
    recycledAt: null,
    createdAt: now,
    updatedAt: now,
    schemaVersion: 1,
  };
  try {
    await merchantCollection(db).insertOne(document);
  } catch (error) {
    if ((error as { code?: number }).code === 11000) {
      throw new ConflictError('A merchant with that name already exists.');
    }
    throw error;
  }
  return {
    id: document._id.toHexString(),
    name: document.name,
    isDefault: false,
    archived: false,
    recycledAt: null,
    transactionCount: 0,
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
    schemaVersion: 1,
  };
}

export async function updateMerchant(
  ownerId: string,
  id: string,
  patch: UpdateMerchantInput,
): Promise<MerchantRecord | null> {
  if (!ObjectId.isValid(id)) return null;
  const db = await database();
  const merchantId = new ObjectId(id);
  const current = await merchantCollection(db).findOne({
    _id: merchantId,
    ownerId,
    ...notRecycledAccountFilter,
  });
  if (!current) return null;
  if (current.isDefault) {
    throw new ConflictError('The default "Other" merchant cannot be renamed.');
  }
  const set: Document = { updatedAt: new Date() };
  if (patch.name !== undefined) {
    set.name = patch.name;
    set.normalizedName = normalizeName(patch.name);
  }
  try {
    await merchantCollection(db).updateOne({ _id: merchantId, ownerId }, { $set: set });
  } catch (error) {
    if ((error as { code?: number }).code === 11000) {
      throw new ConflictError('A merchant with that name already exists.');
    }
    throw error;
  }
  const updated = await merchantCollection(db).findOne({ _id: merchantId, ownerId });
  if (!updated) return null;
  return (await hydrateMerchantRecords(db, ownerId, [updated]))[0];
}

export async function setMerchantArchived(
  ownerId: string,
  id: string,
  archived: boolean,
): Promise<boolean> {
  if (!ObjectId.isValid(id)) return false;
  const db = await database();
  const merchantId = new ObjectId(id);
  const current = await merchantCollection(db).findOne({
    _id: merchantId,
    ownerId,
    ...notRecycledAccountFilter,
  });
  if (!current) return false;
  if (current.isDefault && archived) {
    throw new ConflictError('The default "Other" merchant cannot be archived.');
  }
  const result = await merchantCollection(db).updateOne(
    { _id: merchantId, ownerId, ...notRecycledAccountFilter },
    { $set: { archived, updatedAt: new Date() } },
  );
  return result.matchedCount === 1;
}

export async function moveMerchantToRecycleBin(ownerId: string, id: string): Promise<boolean> {
  if (!ObjectId.isValid(id)) return false;
  const db = await database();
  const merchantId = new ObjectId(id);
  const merchant = await merchantCollection(db).findOne({
    _id: merchantId,
    ownerId,
    ...notRecycledAccountFilter,
  });
  if (!merchant) return false;
  if (merchant.isDefault) {
    throw new ConflictError('The default "Other" merchant cannot be deleted.');
  }
  const txCount = await transactionCollection(db).countDocuments({ ownerId, merchantId });
  if (txCount > 0) {
    throw new ConflictError(
      'Merchants with active transactions cannot be deleted. Archive this merchant instead.',
    );
  }
  const now = new Date();
  const result = await merchantCollection(db).updateOne(
    { _id: merchantId, ownerId, ...notRecycledAccountFilter },
    { $set: { recycledAt: now, updatedAt: now } },
  );
  return result.matchedCount === 1;
}

export async function restoreMerchantFromRecycleBin(ownerId: string, id: string): Promise<boolean> {
  if (!ObjectId.isValid(id)) return false;
  const db = await database();
  const result = await merchantCollection(db).updateOne(
    { _id: new ObjectId(id), ownerId, recycledAt: { $type: 'date' } },
    { $set: { recycledAt: null, updatedAt: new Date() } },
  );
  return result.matchedCount === 1;
}

export async function permanentlyDeleteRecycledMerchant(
  ownerId: string,
  id: string,
): Promise<boolean> {
  if (!ObjectId.isValid(id)) return false;
  const db = await database();
  const merchantId = new ObjectId(id);
  const merchant = await merchantCollection(db).findOne({ _id: merchantId, ownerId });
  if (!merchant) return false;
  if (!merchant.recycledAt) {
    throw new ConflictError(
      'Move this merchant to the recycle bin before permanently deleting it.',
    );
  }
  if (merchant.isDefault) {
    throw new ConflictError('The default "Other" merchant cannot be permanently deleted.');
  }
  const txCount = await transactionCollection(db).countDocuments({ ownerId, merchantId });
  if (txCount > 0) {
    throw new ConflictError(
      'Merchants with transactions cannot be permanently deleted. Restore or archive this merchant instead.',
    );
  }
  const deleted = await merchantCollection(db).deleteOne({
    _id: merchantId,
    ownerId,
    recycledAt: { $type: 'date' },
  });
  return deleted.deletedCount === 1;
}

async function resolveOrCreateMerchant(
  db: Db,
  ownerId: string,
  merchantId?: string | null,
  merchantName?: string,
  session?: ClientSession,
): Promise<MerchantDocument | null> {
  if (merchantId) {
    if (!ObjectId.isValid(merchantId)) {
      throw new InputValidationError('Choose a valid merchant.');
    }
    const existing = await merchantCollection(db).findOne(
      { _id: new ObjectId(merchantId), ownerId, archived: false, ...notRecycledAccountFilter },
      session ? { session } : undefined,
    );
    if (!existing) throw new InputValidationError('Choose an active merchant.');
    return existing;
  }
  const trimmed = merchantName?.trim();
  if (!trimmed) return null;
  await seedDefaultMerchants(db, ownerId);
  const normalized = normalizeName(trimmed);
  const existing = await merchantCollection(db).findOne(
    { ownerId, normalizedName: normalized },
    session ? { session } : undefined,
  );
  if (existing) {
    if (existing.archived || existing.recycledAt) {
      await merchantCollection(db).updateOne(
        { _id: existing._id, ownerId },
        { $set: { archived: false, recycledAt: null, updatedAt: new Date() } },
        session ? { session } : undefined,
      );
    }
    return existing;
  }
  const now = new Date();
  const created: MerchantDocument = {
    _id: new ObjectId(),
    ownerId,
    name: trimmed,
    normalizedName: normalized,
    isDefault: false,
    archived: false,
    recycledAt: null,
    createdAt: now,
    updatedAt: now,
    schemaVersion: 1,
  };
  try {
    await merchantCollection(db).insertOne(created, session ? { session } : undefined);
    return created;
  } catch (error) {
    if ((error as { code?: number }).code !== 11000) throw error;
    return merchantCollection(db).findOne(
      { ownerId, normalizedName: normalized },
      session ? { session } : undefined,
    );
  }
}

export async function updateCategory(
  ownerId: string,
  id: string,
  patch: Partial<Pick<CategoryRecord, 'name' | 'type' | 'icon' | 'color' | 'archived'>>,
): Promise<boolean> {
  if (!ObjectId.isValid(id)) return false;
  const db = await database();
  if (patch.type !== undefined) {
    const current = await categoryCollection(db).findOne(
      { _id: new ObjectId(id), ownerId },
      { projection: { type: 1 } },
    );
    if (!current) return false;
    if (current.type !== patch.type) {
      const [transactionCount, scheduleCount] = await Promise.all([
        transactionCollection(db).countDocuments({ ownerId, categoryId: current._id }),
        db.collection('recurring_schedules').countDocuments({
          ownerId,
          categoryId: current._id,
        }),
      ]);
      if (transactionCount > 0 || scheduleCount > 0) {
        throw new InputValidationError(
          'A category type cannot change after it is used. Create a new category instead.',
        );
      }
    }
  }
  const set: Document = { updatedAt: new Date() };
  if (patch.name !== undefined) {
    set.name = patch.name;
    set.normalizedName = normalizeName(patch.name);
  }
  if (patch.type !== undefined) set.type = patch.type;
  if (patch.icon !== undefined) set.icon = patch.icon;
  if (patch.color !== undefined) set.color = patch.color;
  if (patch.archived !== undefined) set.archived = patch.archived;
  const result = await categoryCollection(db).updateOne(
    { _id: new ObjectId(id), ownerId },
    { $set: set },
  );
  return result.matchedCount === 1;
}

export async function hasCategoryName(
  ownerId: string,
  type: CategoryRecord['type'],
  name: string,
  excludeId?: string,
) {
  const db = await database();
  const query: Document = { ownerId, type, normalizedName: normalizeName(name) };
  if (excludeId && ObjectId.isValid(excludeId)) query._id = { $ne: new ObjectId(excludeId) };
  return (await categoryCollection(db).findOne(query, { projection: { _id: 1 } })) !== null;
}

export async function categoryExistsForOwner(ownerId: string, id: string): Promise<boolean> {
  if (!ObjectId.isValid(id)) return false;
  const db = await database();
  return (
    (await categoryCollection(db).findOne(
      { _id: new ObjectId(id), ownerId },
      { projection: { _id: 1 } },
    )) !== null
  );
}

function transactionRecord(
  document: TransactionDocument,
  accountNames: Map<string, string>,
  categoryNames: Map<string, string>,
  loanNames: Map<string, string>,
  merchantNames: Map<string, string> = new Map(),
  receiptCounts: Map<string, number> = new Map(),
): TransactionRecord {
  const accountId = document.accountId.toHexString();
  const destinationAccountId = document.destinationAccountId?.toHexString() ?? null;
  const categoryId = document.categoryId?.toHexString() ?? null;
  const merchantId = document.merchantId?.toHexString() ?? null;
  const loanId = document.loanId?.toHexString() ?? null;
  const id = document._id.toHexString();
  const incomeDeductions: IncomeDeductionRecord[] = (document.incomeDeductions ?? []).map(
    (entry) => ({
      label: entry.label,
      kind: entry.kind,
      payer: entry.payer,
      amountMinorUnits: entry.amountMinorUnits,
    }),
  );
  const splits: TransactionSplitRecord[] = (document.splits ?? []).map((entry) => {
    const splitCatId = entry.categoryId.toHexString();
    return {
      categoryId: splitCatId,
      categoryName: categoryNames.get(splitCatId) ?? 'Unavailable category',
      amountMinorUnits: entry.amountMinorUnits,
      note: entry.note ?? null,
    };
  });
  return {
    id,
    type: document.type,
    accountId,
    accountName: accountNames.get(accountId) ?? 'Unavailable account',
    destinationAccountId,
    destinationAccountName: destinationAccountId
      ? (accountNames.get(destinationAccountId) ?? 'Unavailable account')
      : null,
    categoryId,
    categoryName: categoryId ? (categoryNames.get(categoryId) ?? 'Unavailable category') : null,
    merchantId,
    merchantName: merchantId ? (merchantNames.get(merchantId) ?? 'Unavailable merchant') : null,
    splits,
    refundOfTransactionId: document.refundOfTransactionId?.toHexString() ?? null,
    refundedMinorUnits: document.refundedMinorUnits,
    recurringScheduleId: document.recurringScheduleId?.toHexString() ?? null,
    recurringDueDate: document.recurringDueDate ? dateOnly(document.recurringDueDate) : null,
    loanId,
    loanName: loanId ? (loanNames.get(loanId) ?? 'Unavailable loan') : null,
    principalMinorUnits: document.principalMinorUnits,
    interestMinorUnits: document.interestMinorUnits,
    amountMinorUnits: document.amountMinorUnits,
    grossAmountMinorUnits: document.grossAmountMinorUnits ?? null,
    incomeDeductions,
    currency: document.currency,
    description: document.description,
    notes: document.notes,
    flag: document.flag ?? null,
    tags: document.tags ?? [],
    paymentMethod: document.paymentMethod ?? null,
    transactionDate: document.transactionDate.toISOString().slice(0, 10),
    transactionTime: formatUtcTime(document.transactionDate),
    voidedAt: document.voidedAt ? document.voidedAt.toISOString() : null,
    voidReason: document.voidReason ?? null,
    createdAt: document.createdAt.toISOString(),
    updatedAt: document.updatedAt ? document.updatedAt.toISOString() : null,
    receiptCount: receiptCounts.get(id) ?? 0,
    schemaVersion: document.schemaVersion,
  };
}

export async function createTransaction(
  ownerId: string,
  input: CreateTransactionInput,
  idempotencyKey: string,
  actor?: AuditActor,
): Promise<TransactionRecord> {
  if (!ObjectId.isValid(input.accountId)) {
    throw new InputValidationError('Choose an active account.');
  }
  const db = await database();
  const collection = transactionCollection(db);
  const fingerprint = transactionFingerprint(input);
  const existing = await collection.findOne({ ownerId, idempotencyKey });
  if (existing) {
    if (existing.idempotencyFingerprint !== fingerprint) {
      throw new InputValidationError(
        'This request key was already used with different details. Close the form and start again.',
      );
    }
    return (await populateTransactionRecords(db, ownerId, [existing]))[0];
  }
  rejectFutureLedgerDate(input.transactionDate, 'Transaction date');
  const sourceAccountId = new ObjectId(input.accountId);
  const sourceAccount = await accountCollection(db).findOne({
    _id: sourceAccountId,
    ownerId,
    archived: false,
    ...notRecycledAccountFilter,
  });
  if (!sourceAccount) throw new InputValidationError('Choose an active account.');

  let destinationAccount: AccountDocument | null = null;
  let destinationAccountId: ObjectId | null = null;
  let category: CategoryDocument | null = null;
  let categoryId: ObjectId | null = null;
  if (input.type === 'transfer') {
    if (!input.destinationAccountId || !ObjectId.isValid(input.destinationAccountId)) {
      throw new InputValidationError('Choose a destination account.');
    }
    destinationAccountId = new ObjectId(input.destinationAccountId);
    if (destinationAccountId.equals(sourceAccountId)) {
      throw new InputValidationError('Choose two different accounts for a transfer.');
    }
    destinationAccount = await accountCollection(db).findOne({
      _id: destinationAccountId,
      ownerId,
      archived: false,
      ...notRecycledAccountFilter,
    });
    if (!destinationAccount)
      throw new InputValidationError('Choose an active destination account.');
    if (sourceAccount.currency !== destinationAccount.currency) {
      throw new InputValidationError(
        'Transfers currently require both accounts to use the same currency.',
      );
    }
  } else if (input.type === 'card-payment') {
    if (sourceAccount.type !== 'credit-card') {
      throw new InputValidationError('Choose an active credit card account for a card payment.');
    }
  } else {
    if (!input.categoryId || !ObjectId.isValid(input.categoryId)) {
      throw new InputValidationError('Choose an active category.');
    }
    categoryId = new ObjectId(input.categoryId);
    category = await categoryCollection(db).findOne({
      _id: categoryId,
      ownerId,
      type: input.type,
      archived: false,
      ...notRecycledAccountFilter,
    });
    if (!category)
      throw new InputValidationError('Choose an active category for this transaction.');
  }

  let merchant: MerchantDocument | null = null;
  if (input.type === 'expense' && (input.merchantId || input.merchantName)) {
    merchant = await resolveOrCreateMerchant(db, ownerId, input.merchantId, input.merchantName);
  }

  const amountMinorUnits = parsePositiveMoneyInput(input.amount, sourceAccount.currency);
  let splits: TransactionSplitDocument[] | null = null;
  const splitCategoryNames = new Map<string, string>();
  if (input.type === 'expense' && input.splits?.length) {
    const splitCatIds = [...new Set(input.splits.map((s) => s.categoryId))].map(
      (id) => new ObjectId(id),
    );
    const splitCategories = await categoryCollection(db)
      .find({
        _id: { $in: splitCatIds },
        ownerId,
        type: 'expense',
        archived: false,
        ...notRecycledAccountFilter,
      })
      .toArray();
    for (const c of splitCategories) splitCategoryNames.set(c._id.toHexString(), c.name);
    if (splitCategoryNames.size !== splitCatIds.length) {
      throw new InputValidationError('Each split line must reference an active expense category.');
    }
    const parsedSplits: TransactionSplitDocument[] = input.splits.map((s) => ({
      categoryId: new ObjectId(s.categoryId),
      amountMinorUnits: parsePositiveMoneyInput(s.amount, sourceAccount.currency),
      note: s.note ?? null,
    }));
    const splitSum = parsedSplits.reduce((sum, s) => sum + s.amountMinorUnits, 0);
    if (splitSum !== amountMinorUnits) {
      throw new InputValidationError(
        `Split amounts (${formatMoney(splitSum, sourceAccount.currency)}) must add up to the transaction total (${formatMoney(amountMinorUnits, sourceAccount.currency)}).`,
      );
    }
    splits = parsedSplits;
    categoryId = parsedSplits[0].categoryId;
  }

  let grossAmountMinorUnits: number | null = null;
  let incomeDeductions: IncomeDeductionDocument[] | null = null;
  if (input.type === 'income' && (input.incomeDeductions?.length || input.grossAmount)) {
    const parsedDeductions: IncomeDeductionDocument[] = (input.incomeDeductions ?? []).map(
      (item) => ({
        label: item.label,
        normalizedLabel: normalizeName(item.label),
        kind: item.kind,
        payer: item.payer,
        amountMinorUnits: parsePositiveMoneyInput(item.amount, sourceAccount.currency),
      }),
    );
    const employeeDeductionsTotal = parsedDeductions
      .filter((item) => item.payer === 'employee')
      .reduce((sum, item) => sum + item.amountMinorUnits, 0);
    if (input.grossAmount) {
      const parsedGross = parsePositiveMoneyInput(input.grossAmount, sourceAccount.currency);
      if (parsedGross - employeeDeductionsTotal !== amountMinorUnits) {
        throw new InputValidationError(
          `Gross pay minus employee deductions (${formatMoney(parsedGross - employeeDeductionsTotal, sourceAccount.currency)}) must equal the net deposit amount (${formatMoney(amountMinorUnits, sourceAccount.currency)}).`,
        );
      }
      grossAmountMinorUnits = parsedGross;
    } else {
      grossAmountMinorUnits = amountMinorUnits + employeeDeductionsTotal;
    }
    incomeDeductions = parsedDeductions;
  }

  const now = new Date();
  const document: TransactionDocument = {
    _id: new ObjectId(),
    ownerId,
    type: input.type,
    idempotencyKey,
    idempotencyFingerprint: fingerprint,
    accountId: sourceAccountId,
    destinationAccountId,
    categoryId,
    merchantId: merchant?._id ?? null,
    splits,
    refundOfTransactionId: null,
    refundedMinorUnits: 0,
    recurringScheduleId: null,
    recurringDueDate: null,
    loanId: null,
    principalMinorUnits: 0,
    interestMinorUnits: 0,
    amountMinorUnits,
    grossAmountMinorUnits,
    incomeDeductions,
    currency: sourceAccount.currency,
    description: input.description,
    notes: input.notes,
    flag: input.flag ?? null,
    tags: input.tags?.length ? input.tags : null,
    paymentMethod: input.paymentMethod ?? null,
    transactionDate: input.transactionDate,
    createdAt: now,
    schemaVersion: 1,
  };
  try {
    await collection.insertOne(document);
  } catch (error) {
    if ((error as { code?: number }).code !== 11000) throw error;
    const duplicate = await collection.findOne({ ownerId, idempotencyKey });
    if (!duplicate) throw error;
    if (duplicate.idempotencyFingerprint !== fingerprint) {
      throw new InputValidationError(
        'This request key was already used with different details. Close the form and start again.',
      );
    }
    return (await populateTransactionRecords(db, ownerId, [duplicate]))[0];
  }
  const accountNames = new Map([[input.accountId, sourceAccount.name]]);
  if (destinationAccount && destinationAccountId) {
    accountNames.set(destinationAccountId.toHexString(), destinationAccount.name);
  }
  const categoryNames = new Map<string, string>(splitCategoryNames);
  if (category && categoryId) categoryNames.set(categoryId.toHexString(), category.name);
  const merchantNames = new Map<string, string>();
  if (merchant) merchantNames.set(merchant._id.toHexString(), merchant.name);
  await recordTransactionAudit(db, {
    ownerId,
    transactionId: document._id,
    action: 'created',
    actor,
    summary: `Created ${input.type} transaction`,
    changes: [
      { field: 'Description', before: null, after: input.description },
      {
        field: 'Amount',
        before: null,
        after: formatMoney(amountMinorUnits, sourceAccount.currency),
      },
      ...(grossAmountMinorUnits !== null
        ? [
            {
              field: 'Gross pay',
              before: null,
              after: formatMoney(grossAmountMinorUnits, sourceAccount.currency),
            },
          ]
        : []),
      { field: 'Account', before: null, after: sourceAccount.name },
      ...(destinationAccount
        ? [{ field: 'Destination account', before: null, after: destinationAccount.name }]
        : []),
      ...(category ? [{ field: 'Category', before: null, after: category.name }] : []),
      ...(merchant ? [{ field: 'Merchant', before: null, after: merchant.name }] : []),
      { field: 'Date', before: null, after: dateOnly(input.transactionDate) },
      ...(input.flag ? [{ field: 'Flag', before: null, after: input.flag }] : []),
      ...(input.tags?.length
        ? [{ field: 'Tags', before: null, after: input.tags.join(', ') }]
        : []),
      ...(input.notes ? [{ field: 'Notes', before: null, after: input.notes }] : []),
    ],
    createdAt: now,
  });
  return transactionRecord(document, accountNames, categoryNames, new Map(), merchantNames);
}

function refundFingerprint(originalTransactionId: string, input: CreateRefundInput): string {
  return createHash('sha256')
    .update(
      JSON.stringify({
        originalTransactionId,
        accountId: input.accountId ?? null,
        newGiftCard: input.newGiftCard ?? null,
        amount: input.amount,
        description: input.description,
        notes: input.notes,
        transactionDate: input.transactionDate.toISOString(),
      }),
    )
    .digest('hex');
}

export async function createRefund(
  ownerId: string,
  originalTransactionId: string,
  input: CreateRefundInput,
  idempotencyKey: string,
  actor?: AuditActor,
): Promise<TransactionRecord> {
  if (!ObjectId.isValid(originalTransactionId)) {
    throw new InputValidationError('Choose a valid expense to refund.');
  }
  if (!input.newGiftCard && (!input.accountId || !ObjectId.isValid(input.accountId))) {
    throw new InputValidationError('Choose an active account or enter a new gift card.');
  }

  const db = await database();
  const collection = transactionCollection(db);
  const originalId = new ObjectId(originalTransactionId);
  const fingerprint = refundFingerprint(originalTransactionId, input);
  const session: ClientSession = (await getMongoClient()).startSession();
  let document: TransactionDocument | undefined;
  let duplicate: TransactionDocument | null = null;

  try {
    await session.withTransaction(async () => {
      document = undefined;
      const existing = await collection.findOne({ ownerId, idempotencyKey }, { session });
      if (existing) {
        if (existing.idempotencyFingerprint !== fingerprint) {
          throw new InputValidationError(
            'This request key was already used with different refund details. Close the form and start again.',
          );
        }
        document = existing;
        return;
      }

      const original = await collection.findOne(
        { _id: originalId, ownerId, type: 'expense', ...notVoidedTransactionFilter },
        { session },
      );
      if (!original) throw new InputValidationError('Only an existing expense can be refunded.');
      rejectFutureLedgerDate(input.transactionDate, 'Refund date');
      if (dateOnly(input.transactionDate) < dateOnly(original.transactionDate)) {
        throw new InputValidationError(
          'Refund date must be on or after the original expense date.',
        );
      }

      let refundAccount: AccountDocument | null = null;
      if (input.newGiftCard) {
        const normalizedGiftCardName = normalizeName(input.newGiftCard.name);
        const existingGiftCard = await accountCollection(db).findOne(
          { ownerId, normalizedName: normalizedGiftCardName },
          { session },
        );
        if (existingGiftCard) {
          throw new ConflictError(
            'An account with that gift card name already exists. Select it from the account list or choose another name.',
          );
        }
        const now = new Date();
        const createdGiftCard: AccountDocument = {
          _id: new ObjectId(),
          ownerId,
          name: input.newGiftCard.name,
          normalizedName: normalizedGiftCardName,
          institution: input.newGiftCard.institution,
          type: 'gift-card',
          currency: original.currency,
          openingBalanceMinorUnits: 0,
          archived: false,
          recycledAt: null,
          createdAt: now,
          updatedAt: now,
          schemaVersion: 1,
        };
        await accountCollection(db).insertOne(createdGiftCard, { session });
        refundAccount = createdGiftCard;
      } else if (input.accountId) {
        refundAccount = await accountCollection(db).findOne(
          {
            _id: new ObjectId(input.accountId),
            ownerId,
            archived: false,
            ...notRecycledAccountFilter,
          },
          { session },
        );
      }
      if (!refundAccount) throw new InputValidationError('Choose an active refund account.');
      if (refundAccount.currency !== original.currency) {
        throw new InputValidationError('The refund account must use the expense currency.');
      }

      const amountMinorUnits = parsePositiveMoneyInput(input.amount, original.currency);
      if (original.refundedMinorUnits + amountMinorUnits > original.amountMinorUnits) {
        throw new InputValidationError('Refund amount exceeds the remaining refundable amount.');
      }
      const reserved = await collection.updateOne(
        {
          _id: originalId,
          ownerId,
          type: 'expense',
          $expr: {
            $lte: [{ $add: ['$refundedMinorUnits', amountMinorUnits] }, '$amountMinorUnits'],
          },
        },
        { $inc: { refundedMinorUnits: amountMinorUnits } },
        { session },
      );
      if (reserved.matchedCount !== 1) {
        throw new InputValidationError('Refund amount exceeds the remaining refundable amount.');
      }

      const refund: TransactionDocument = {
        _id: new ObjectId(),
        ownerId,
        type: 'refund',
        idempotencyKey,
        idempotencyFingerprint: fingerprint,
        accountId: refundAccount._id,
        destinationAccountId: null,
        categoryId: original.categoryId,
        merchantId: original.merchantId ?? null,
        refundOfTransactionId: original._id,
        refundedMinorUnits: 0,
        recurringScheduleId: null,
        recurringDueDate: null,
        loanId: null,
        principalMinorUnits: 0,
        interestMinorUnits: 0,
        amountMinorUnits,
        grossAmountMinorUnits: null,
        incomeDeductions: null,
        currency: original.currency,
        description: input.description,
        notes: input.notes,
        transactionDate: input.transactionDate,
        createdAt: new Date(),
        schemaVersion: 1,
      };
      await collection.insertOne(refund, { session });
      await Promise.all([
        recordTransactionAudit(
          db,
          {
            ownerId,
            transactionId: refund._id,
            action: 'created',
            actor,
            summary: `Recorded refund linked to ${original.description}`,
            changes: [
              { field: 'Description', before: null, after: input.description },
              {
                field: 'Amount',
                before: null,
                after: formatMoney(amountMinorUnits, original.currency),
              },
              { field: 'Account', before: null, after: refundAccount.name },
              { field: 'Date', before: null, after: dateOnly(input.transactionDate) },
              ...(input.notes ? [{ field: 'Notes', before: null, after: input.notes }] : []),
            ],
            createdAt: refund.createdAt,
          },
          session,
        ),
        recordTransactionAudit(
          db,
          {
            ownerId,
            transactionId: original._id,
            action: 'refund_recorded',
            actor,
            summary: `Refund recorded: ${input.description}`,
            changes: [
              {
                field: 'Refunded total',
                before: formatMoney(original.refundedMinorUnits, original.currency),
                after: formatMoney(
                  original.refundedMinorUnits + amountMinorUnits,
                  original.currency,
                ),
              },
            ],
            createdAt: refund.createdAt,
          },
          session,
        ),
      ]);
      document = refund;
    });
  } catch (error) {
    if ((error as { code?: number }).code !== 11000) throw error;
    duplicate = await collection.findOne({ ownerId, idempotencyKey });
    if (!duplicate) throw error;
    if (duplicate.idempotencyFingerprint !== fingerprint) {
      throw new InputValidationError(
        'This request key was already used with different refund details. Close the form and start again.',
      );
    }
    document = duplicate;
  } finally {
    await session.endSession();
  }

  if (!document) throw new Error('Refund transaction completed without a ledger entry.');
  return (await populateTransactionRecords(db, ownerId, [document]))[0];
}

function recurringScheduleRecord(
  document: RecurringScheduleDocument,
  accountName: string,
  categoryName: string,
): RecurringScheduleRecord {
  return {
    id: document._id.toHexString(),
    name: document.name,
    type: document.type,
    accountId: document.accountId.toHexString(),
    accountName,
    categoryId: document.categoryId.toHexString(),
    categoryName,
    amountMinorUnits: document.amountMinorUnits,
    currency: document.currency,
    cadence: document.cadence,
    startDate: dateOnly(document.startDate),
    nextDueDate: dateOnly(document.nextDueDate),
    lastPaidDate: document.lastPaidDate ? dateOnly(document.lastPaidDate) : null,
    status: document.status,
    autoPost: document.autoPost === true,
    createdAt: document.createdAt.toISOString(),
    updatedAt: document.updatedAt.toISOString(),
    schemaVersion: document.schemaVersion,
  };
}

async function populateRecurringSchedules(
  db: Db,
  ownerId: string,
  documents: RecurringScheduleDocument[],
): Promise<RecurringScheduleRecord[]> {
  const accountIds = documents.map((document) => document.accountId);
  const categoryIds = documents.map((document) => document.categoryId);
  const [accounts, categories] = await Promise.all([
    accountIds.length
      ? accountCollection(db)
          .find({ ownerId, _id: { $in: accountIds } })
          .project<{ _id: ObjectId; name: string }>({ _id: 1, name: 1 })
          .toArray()
      : [],
    categoryIds.length
      ? categoryCollection(db)
          .find({ ownerId, _id: { $in: categoryIds } })
          .project<{ _id: ObjectId; name: string }>({ _id: 1, name: 1 })
          .toArray()
      : [],
  ]);
  const accountNames = new Map(
    accounts.map((account) => [account._id.toHexString(), account.name]),
  );
  const categoryNames = new Map(
    categories.map((category) => [category._id.toHexString(), category.name]),
  );
  return documents.map((document) =>
    recurringScheduleRecord(
      document,
      accountNames.get(document.accountId.toHexString()) ?? 'Unavailable account',
      categoryNames.get(document.categoryId.toHexString()) ?? 'Unavailable category',
    ),
  );
}

export async function listRecurringSchedules(ownerId: string): Promise<RecurringScheduleRecord[]> {
  const db = await database();
  const documents = await db
    .collection<RecurringScheduleDocument>('recurring_schedules')
    .find({ ownerId })
    .sort({ status: 1, nextDueDate: 1, name: 1 })
    .toArray();
  return populateRecurringSchedules(db, ownerId, documents);
}

export async function createRecurringSchedule(
  ownerId: string,
  input: CreateRecurringScheduleInput,
  idempotencyKey: string,
): Promise<RecurringScheduleRecord> {
  if (!ObjectId.isValid(input.accountId))
    throw new InputValidationError('Choose an active account.');
  if (!ObjectId.isValid(input.categoryId))
    throw new InputValidationError('Choose an active category.');
  const db = await database();
  const schedules = db.collection<RecurringScheduleDocument>('recurring_schedules');
  const fingerprint = createHash('sha256')
    .update(
      JSON.stringify({
        ...input,
        startDate: input.startDate.toISOString(),
      }),
    )
    .digest('hex');
  const existing = await schedules.findOne({ ownerId, idempotencyKey });
  if (existing) {
    if (existing.idempotencyFingerprint !== fingerprint) {
      throw new InputValidationError(
        'This request key was already used for different schedule details.',
      );
    }
    return (await populateRecurringSchedules(db, ownerId, [existing]))[0];
  }
  const [account, category] = await Promise.all([
    accountCollection(db).findOne({
      _id: new ObjectId(input.accountId),
      ownerId,
      archived: false,
      ...notRecycledAccountFilter,
    }),
    categoryCollection(db).findOne({
      _id: new ObjectId(input.categoryId),
      ownerId,
      type: input.type,
      archived: false,
    }),
  ]);
  if (!account) throw new InputValidationError('Choose an active account.');
  if (!category) throw new InputValidationError('Choose an active category for this schedule.');
  const amountMinorUnits = parsePositiveMoneyInput(input.amount, account.currency);
  const now = new Date();
  const document: RecurringScheduleDocument = {
    _id: new ObjectId(),
    ownerId,
    name: input.name,
    type: input.type,
    accountId: account._id,
    categoryId: category._id,
    amountMinorUnits,
    currency: account.currency,
    cadence: input.cadence,
    startDate: input.startDate,
    nextDueDate: input.startDate,
    lastPaidDate: null,
    anchorDay: input.startDate.getUTCDate(),
    anchorMonth: input.startDate.getUTCMonth(),
    status: 'active',
    autoPost: input.autoPost === true,
    idempotencyKey,
    idempotencyFingerprint: fingerprint,
    createdAt: now,
    updatedAt: now,
    schemaVersion: 1,
  };
  try {
    await schedules.insertOne(document);
  } catch (error) {
    if ((error as { code?: number }).code !== 11000) throw error;
    const duplicate = await schedules.findOne({ ownerId, idempotencyKey });
    if (!duplicate) throw error;
    if (duplicate.idempotencyFingerprint !== fingerprint) {
      throw new InputValidationError(
        'This request key was already used for different schedule details.',
      );
    }
    return (await populateRecurringSchedules(db, ownerId, [duplicate]))[0];
  }
  return recurringScheduleRecord(document, account.name, category.name);
}

export async function updateRecurringScheduleSettings(
  ownerId: string,
  id: string,
  updates: { status?: RecurringStatus; autoPost?: boolean },
): Promise<boolean> {
  if (!ObjectId.isValid(id)) return false;
  const $set: Partial<RecurringScheduleDocument> = { updatedAt: new Date() };
  if (updates.status !== undefined) $set.status = updates.status;
  if (updates.autoPost !== undefined) $set.autoPost = updates.autoPost;
  const db = await database();
  const result = await db
    .collection<RecurringScheduleDocument>('recurring_schedules')
    .updateOne({ _id: new ObjectId(id), ownerId }, { $set });
  return result.matchedCount === 1;
}

export async function setRecurringScheduleStatus(
  ownerId: string,
  id: string,
  status: RecurringStatus,
): Promise<boolean> {
  return updateRecurringScheduleSettings(ownerId, id, { status });
}

export async function recordRecurringPayment(
  ownerId: string,
  scheduleId: string,
  expectedDueDate: Date,
  transactionDate: Date,
  idempotencyKey: string,
  actor?: AuditActor,
): Promise<TransactionRecord> {
  if (!ObjectId.isValid(scheduleId)) throw new InputValidationError('Choose a valid schedule.');
  const db = await database();
  const schedules = db.collection<RecurringScheduleDocument>('recurring_schedules');
  const transactions = transactionCollection(db);
  const scheduleObjectId = new ObjectId(scheduleId);
  const fingerprint = createHash('sha256')
    .update(
      JSON.stringify({
        scheduleId,
        expectedDueDate: expectedDueDate.toISOString(),
        transactionDate: transactionDate.toISOString(),
      }),
    )
    .digest('hex');
  const session = (await getMongoClient()).startSession();
  let document: TransactionDocument | undefined;

  try {
    await session.withTransaction(async () => {
      document = undefined;
      const existing = await transactions.findOne({ ownerId, idempotencyKey }, { session });
      if (existing) {
        if (existing.idempotencyFingerprint !== fingerprint) {
          throw new InputValidationError('This request key was already used for another payment.');
        }
        document = existing;
        return;
      }

      const schedule = await schedules.findOne(
        { _id: scheduleObjectId, ownerId, status: 'active' },
        { session },
      );
      if (!schedule) throw new InputValidationError('This schedule is paused or unavailable.');
      if (schedule.nextDueDate.getTime() !== expectedDueDate.getTime()) {
        throw new InputValidationError(
          'This scheduled payment has already been recorded. Refresh the schedule.',
        );
      }
      const todayUtc = utcToday();
      if (schedule.nextDueDate > todayUtc) {
        throw new InputValidationError(
          `This payment is not due until ${dateOnly(schedule.nextDueDate)}.`,
        );
      }
      if (transactionDate > todayUtc) {
        throw new InputValidationError('Payment date cannot be in the future.');
      }

      const account = await accountCollection(db).findOne(
        { _id: schedule.accountId, ownerId, archived: false, ...notRecycledAccountFilter },
        { session },
      );
      const category = await categoryCollection(db).findOne(
        { _id: schedule.categoryId, ownerId, type: schedule.type, archived: false },
        { session },
      );
      if (!account)
        throw new InputValidationError('Restore the schedule account before recording payment.');
      if (!category)
        throw new InputValidationError('Restore the schedule category before recording payment.');
      if (transactionDate < schedule.startDate) {
        throw new InputValidationError('Payment date cannot be before the schedule start date.');
      }
      if (schedule.lastPaidDate && transactionDate < schedule.lastPaidDate) {
        throw new InputValidationError('Recurring payments must be recorded in date order.');
      }

      const nextDueDate = nextOccurrenceDate(
        schedule.nextDueDate,
        schedule.cadence,
        schedule.anchorDay,
        schedule.anchorMonth,
      );
      const advanced = await schedules.updateOne(
        {
          _id: schedule._id,
          ownerId,
          status: 'active',
          nextDueDate: schedule.nextDueDate,
        },
        { $set: { nextDueDate, lastPaidDate: transactionDate, updatedAt: new Date() } },
        { session },
      );
      if (advanced.matchedCount !== 1) {
        throw new InputValidationError('This scheduled payment has already been recorded.');
      }

      const payment: TransactionDocument = {
        _id: new ObjectId(),
        ownerId,
        type: schedule.type,
        idempotencyKey,
        idempotencyFingerprint: fingerprint,
        accountId: account._id,
        destinationAccountId: null,
        categoryId: category._id,
        refundOfTransactionId: null,
        refundedMinorUnits: 0,
        recurringScheduleId: schedule._id,
        recurringDueDate: schedule.nextDueDate,
        loanId: null,
        principalMinorUnits: 0,
        interestMinorUnits: 0,
        amountMinorUnits: schedule.amountMinorUnits,
        currency: schedule.currency,
        description: schedule.name,
        notes: `Recurring ${schedule.cadence} payment`,
        transactionDate,
        createdAt: new Date(),
        schemaVersion: 1,
      };
      await transactions.insertOne(payment, { session });
      await recordTransactionAudit(
        db,
        {
          ownerId,
          transactionId: payment._id,
          action: 'created',
          actor,
          summary: `Recorded recurring ${schedule.cadence} payment`,
          changes: [
            { field: 'Description', before: null, after: schedule.name },
            {
              field: 'Amount',
              before: null,
              after: formatMoney(schedule.amountMinorUnits, schedule.currency),
            },
            { field: 'Account', before: null, after: account.name },
            { field: 'Category', before: null, after: category.name },
            { field: 'Date', before: null, after: dateOnly(transactionDate) },
          ],
          createdAt: payment.createdAt,
        },
        session,
      );
      document = payment;
    });
  } catch (error) {
    if ((error as { code?: number }).code !== 11000) throw error;
    const existing = await transactions.findOne({ ownerId, idempotencyKey });
    if (existing) {
      if (existing.idempotencyFingerprint !== fingerprint) {
        throw new InputValidationError('This request key was already used for another payment.');
      }
      document = existing;
    } else {
      throw new InputValidationError('This scheduled payment has already been recorded.');
    }
  } finally {
    await session.endSession();
  }

  if (!document) throw new Error('Recurring payment completed without a ledger entry.');
  return (await populateTransactionRecords(db, ownerId, [document]))[0];
}

export async function listTransactions(
  ownerId: string,
  filters: TransactionFilters = {},
): Promise<{
  transactions: TransactionRecord[];
  total: number;
  voidedCount: number;
  page: number;
  pageSize: number;
}> {
  const db = await database();
  const baseQuery: Document = { ownerId };
  const baseAndConditions: Document[] = [];
  if (filters.type) baseQuery.type = filters.type;
  if (filters.accountId && ObjectId.isValid(filters.accountId)) {
    const accountId = new ObjectId(filters.accountId);
    baseAndConditions.push({ $or: [{ accountId }, { destinationAccountId: accountId }] });
  }
  if (filters.categoryId && ObjectId.isValid(filters.categoryId)) {
    baseQuery.categoryId = new ObjectId(filters.categoryId);
  }
  if (filters.merchantId && ObjectId.isValid(filters.merchantId)) {
    baseQuery.merchantId = new ObjectId(filters.merchantId);
  }
  if (filters.flag) {
    baseQuery.flag = filters.flag;
  }
  if (filters.tag) {
    baseQuery.tags = new RegExp(`^${filters.tag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');
  }
  if (filters.paymentMethod) {
    baseQuery.paymentMethod = filters.paymentMethod;
  }
  if (filters.from || filters.to) {
    baseQuery.transactionDate = {
      ...(filters.from ? { $gte: filters.from } : {}),
      ...(filters.to ? { $lt: filters.to } : {}),
    };
  }
  const search = filters.query?.trim();
  if (search) {
    const pattern = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    baseAndConditions.push({ $or: [{ description: pattern }, { notes: pattern }] });
  }
  const listAndConditions =
    filters.includeVoided === false
      ? [...baseAndConditions, notVoidedTransactionFilter]
      : baseAndConditions;
  const listQuery: Document =
    listAndConditions.length > 0 ? { ...baseQuery, $and: listAndConditions } : baseQuery;
  const voidedCountQuery: Document = {
    ...baseQuery,
    ...(baseAndConditions.length > 0 ? { $and: baseAndConditions } : {}),
    voidedAt: { $type: 'date' },
  };
  const page = Math.max(1, Math.floor(filters.page ?? 1));
  const pageSize = Math.min(100, Math.max(1, Math.floor(filters.pageSize ?? 25)));
  const collection = transactionCollection(db);
  const [documents, total, voidedCount] = await Promise.all([
    collection
      .find(listQuery)
      .sort({ transactionDate: -1, _id: -1 })
      .skip((page - 1) * pageSize)
      .limit(pageSize)
      .toArray(),
    collection.countDocuments(listQuery),
    collection.countDocuments(voidedCountQuery),
  ]);
  return {
    transactions: await populateTransactionRecords(db, ownerId, documents),
    total,
    voidedCount,
    page,
    pageSize,
  };
}

async function populateTransactionRecords(
  db: Db,
  ownerId: string,
  documents: TransactionDocument[],
): Promise<TransactionRecord[]> {
  const accountIds = new Map<string, ObjectId>();
  const categoryIds = new Map<string, ObjectId>();
  const merchantIds = new Map<string, ObjectId>();
  const loanIds = new Map<string, ObjectId>();
  for (const document of documents) {
    accountIds.set(document.accountId.toHexString(), document.accountId);
    if (document.destinationAccountId) {
      accountIds.set(document.destinationAccountId.toHexString(), document.destinationAccountId);
    }
    if (document.categoryId)
      categoryIds.set(document.categoryId.toHexString(), document.categoryId);
    if (document.splits?.length) {
      for (const split of document.splits) {
        categoryIds.set(split.categoryId.toHexString(), split.categoryId);
      }
    }
    if (document.merchantId)
      merchantIds.set(document.merchantId.toHexString(), document.merchantId);
    if (document.loanId) loanIds.set(document.loanId.toHexString(), document.loanId);
  }
  const txIds = documents.map((document) => document._id);
  const [accounts, categories, merchants, loans, receiptAgg] = await Promise.all([
    accountIds.size
      ? accountCollection(db)
          .find({ ownerId, _id: { $in: [...accountIds.values()] } })
          .project({ _id: 1, name: 1 })
          .toArray()
      : [],
    categoryIds.size
      ? categoryCollection(db)
          .find({ ownerId, _id: { $in: [...categoryIds.values()] } })
          .project({ _id: 1, name: 1 })
          .toArray()
      : [],
    merchantIds.size
      ? merchantCollection(db)
          .find({ ownerId, _id: { $in: [...merchantIds.values()] } })
          .project({ _id: 1, name: 1 })
          .toArray()
      : [],
    loanIds.size
      ? loanCollection(db)
          .find({ ownerId, _id: { $in: [...loanIds.values()] } })
          .project({ _id: 1, name: 1 })
          .toArray()
      : [],
    txIds.length
      ? receiptCollection(db)
          .aggregate<{ _id: ObjectId; count: number }>([
            { $match: { ownerId, transactionId: { $in: txIds } } },
            { $group: { _id: '$transactionId', count: { $sum: 1 } } },
          ])
          .toArray()
      : [],
  ]);
  const accountNames = new Map(
    accounts.map((account) => [account._id.toHexString(), account.name]),
  );
  const categoryNames = new Map(
    categories.map((category) => [category._id.toHexString(), category.name]),
  );
  const merchantNames = new Map(
    merchants.map((merchant) => [merchant._id.toHexString(), merchant.name]),
  );
  const loanNames = new Map(loans.map((loan) => [loan._id.toHexString(), loan.name]));
  const receiptCounts = new Map(receiptAgg.map(({ _id, count }) => [_id.toHexString(), count]));
  return documents.map((document) =>
    transactionRecord(
      document,
      accountNames,
      categoryNames,
      loanNames,
      merchantNames,
      receiptCounts,
    ),
  );
}

function receiptRecord(document: TransactionReceiptDocument): TransactionReceiptRecord {
  return {
    id: document._id.toHexString(),
    transactionId: document.transactionId.toHexString(),
    fileName: document.fileName,
    contentType: document.contentType,
    sizeBytes: document.sizeBytes,
    uploadedBy: document.uploadedBy,
    createdAt: document.createdAt.toISOString(),
  };
}

function auditRecord(document: TransactionAuditDocument): TransactionAuditEntry {
  return {
    id: document._id.toHexString(),
    transactionId: document.transactionId.toHexString(),
    action: document.action,
    actorId: document.actorId,
    actorName: document.actorName,
    summary: document.summary,
    changes: document.changes,
    createdAt: document.createdAt.toISOString(),
  };
}

export async function getTransactionDetail(
  ownerId: string,
  id: string,
): Promise<TransactionDetailRecord | null> {
  if (!ObjectId.isValid(id)) return null;
  const db = await database();
  const transactionId = new ObjectId(id);
  const document = await transactionCollection(db).findOne({ _id: transactionId, ownerId });
  if (!document) return null;
  const [hydratedList, receipts, auditDocs, refundDocs] = await Promise.all([
    populateTransactionRecords(db, ownerId, [document]),
    receiptCollection(db).find({ ownerId, transactionId }).sort({ createdAt: -1 }).toArray(),
    auditLogCollection(db)
      .find({ ownerId, transactionId })
      .sort({ createdAt: -1, _id: -1 })
      .toArray(),
    document.type === 'expense'
      ? transactionCollection(db)
          .find({ ownerId, refundOfTransactionId: transactionId })
          .sort({ transactionDate: -1, _id: -1 })
          .toArray()
      : Promise.resolve([]),
  ]);
  const refunds = refundDocs.length
    ? await populateTransactionRecords(db, ownerId, refundDocs)
    : [];
  return {
    transaction: hydratedList[0],
    receipts: receipts.map(receiptRecord),
    auditLog: auditDocs.map(auditRecord),
    refunds,
    receiptStorageConfigured: isReceiptStorageConfigured(),
  };
}

export async function updateTransaction(
  ownerId: string,
  id: string,
  patch: UpdateTransactionInput,
  actor?: AuditActor,
): Promise<TransactionDetailRecord | null> {
  if (!ObjectId.isValid(id)) return null;
  const db = await database();
  const transactionId = new ObjectId(id);
  const current = await transactionCollection(db).findOne({ _id: transactionId, ownerId });
  if (!current) return null;

  const set: Document = {};
  const changes: TransactionAuditChange[] = [];

  if (patch.description !== undefined && patch.description !== current.description) {
    set.description = patch.description;
    changes.push({ field: 'Description', before: current.description, after: patch.description });
  }
  if (patch.notes !== undefined && patch.notes !== current.notes) {
    set.notes = patch.notes;
    changes.push({
      field: 'Notes',
      before: current.notes || null,
      after: patch.notes || null,
    });
  }
  if (patch.flag !== undefined && patch.flag !== (current.flag ?? null)) {
    set.flag = patch.flag;
    changes.push({
      field: 'Flag',
      before: current.flag ?? null,
      after: patch.flag,
    });
  }
  if (
    patch.paymentMethod !== undefined &&
    patch.paymentMethod !== (current.paymentMethod ?? null)
  ) {
    set.paymentMethod = patch.paymentMethod;
    changes.push({
      field: 'Payment method',
      before: current.paymentMethod ? paymentMethodLabels[current.paymentMethod] : null,
      after: patch.paymentMethod ? paymentMethodLabels[patch.paymentMethod] : null,
    });
  }
  if (patch.tags !== undefined) {
    const prevTags = current.tags ?? [];
    const nextTags = patch.tags;
    if (prevTags.join(',') !== nextTags.join(',')) {
      set.tags = nextTags.length > 0 ? nextTags : null;
      changes.push({
        field: 'Tags',
        before: prevTags.length > 0 ? prevTags.join(', ') : null,
        after: nextTags.length > 0 ? nextTags.join(', ') : null,
      });
    }
  }
  if (patch.transactionDate !== undefined) {
    const nextIso = patch.transactionDate.toISOString();
    const prevIso = current.transactionDate.toISOString();
    if (nextIso !== prevIso) {
      rejectFutureLedgerDate(patch.transactionDate, 'Transaction date');
      if (current.type === 'expense') {
        const earliestRefund = await transactionCollection(db).findOne(
          { ownerId, refundOfTransactionId: transactionId },
          { sort: { transactionDate: 1 }, projection: { transactionDate: 1 } },
        );
        if (
          earliestRefund &&
          dateOnly(patch.transactionDate) > dateOnly(earliestRefund.transactionDate)
        ) {
          throw new InputValidationError(
            'Expense date cannot be moved after an existing linked refund.',
          );
        }
      }
      if (current.type === 'refund' && current.refundOfTransactionId) {
        const original = await transactionCollection(db).findOne(
          { _id: current.refundOfTransactionId, ownerId },
          { projection: { transactionDate: 1 } },
        );
        if (original && dateOnly(patch.transactionDate) < dateOnly(original.transactionDate)) {
          throw new InputValidationError(
            'Refund date must be on or after the original expense date.',
          );
        }
      }
      set.transactionDate = patch.transactionDate;
      const prevTime = formatUtcTime(current.transactionDate);
      const nextTime = formatUtcTime(patch.transactionDate);
      changes.push({
        field: 'Date & time',
        before: prevTime
          ? `${dateOnly(current.transactionDate)} ${prevTime}`
          : dateOnly(current.transactionDate),
        after: nextTime
          ? `${dateOnly(patch.transactionDate)} ${nextTime}`
          : dateOnly(patch.transactionDate),
      });
    }
  }
  if (patch.categoryId !== undefined) {
    if (current.type !== 'income' && current.type !== 'expense') {
      throw new InputValidationError('Only income and expense transactions can change category.');
    }
    const nextCatId = new ObjectId(patch.categoryId);
    if (!current.categoryId || !current.categoryId.equals(nextCatId)) {
      const [nextCategory, prevCategory] = await Promise.all([
        categoryCollection(db).findOne({
          _id: nextCatId,
          ownerId,
          type: current.type,
          archived: false,
          ...notRecycledAccountFilter,
        }),
        current.categoryId
          ? categoryCollection(db).findOne(
              { _id: current.categoryId, ownerId },
              { projection: { name: 1 } },
            )
          : Promise.resolve(null),
      ]);
      if (!nextCategory) {
        throw new InputValidationError('Choose an active category matching this transaction type.');
      }
      set.categoryId = nextCategory._id;
      changes.push({
        field: 'Category',
        before: prevCategory?.name ?? null,
        after: nextCategory.name,
      });
    }
  }
  if (patch.merchantId !== undefined || patch.merchantName !== undefined) {
    if (current.type !== 'expense' && current.type !== 'refund') {
      throw new InputValidationError('Only expense and refund transactions can set a merchant.');
    }
    const prevMerchant = current.merchantId
      ? await merchantCollection(db).findOne(
          { _id: current.merchantId, ownerId },
          { projection: { name: 1 } },
        )
      : null;
    if (patch.merchantId === null && !patch.merchantName) {
      if (current.merchantId) {
        set.merchantId = null;
        changes.push({ field: 'Merchant', before: prevMerchant?.name ?? null, after: null });
      }
    } else {
      const nextMerchant = await resolveOrCreateMerchant(
        db,
        ownerId,
        patch.merchantId ?? undefined,
        patch.merchantName,
      );
      const nextId = nextMerchant?._id ?? null;
      const changed =
        (nextId === null && current.merchantId != null) ||
        (nextId !== null && (!current.merchantId || !current.merchantId.equals(nextId)));
      if (changed) {
        set.merchantId = nextId;
        changes.push({
          field: 'Merchant',
          before: prevMerchant?.name ?? null,
          after: nextMerchant?.name ?? null,
        });
      }
    }
  }

  if (changes.length > 0) {
    const now = new Date();
    set.updatedAt = now;
    await transactionCollection(db).updateOne({ _id: transactionId, ownerId }, { $set: set });
    await recordTransactionAudit(db, {
      ownerId,
      transactionId,
      action: 'updated',
      actor,
      summary: `Updated ${changes.map((c) => c.field.toLowerCase()).join(', ')}`,
      changes,
      createdAt: now,
    });
  }

  return getTransactionDetail(ownerId, id);
}

export async function addTransactionReceipt(
  ownerId: string,
  transactionId: string,
  upload: { fileName: string; declaredMimeType: string; bytes: Uint8Array },
  actor?: AuditActor,
): Promise<TransactionReceiptRecord> {
  if (!ObjectId.isValid(transactionId)) {
    throw new NotFoundError('Transaction not found.');
  }
  const db = await database();
  const txObjectId = new ObjectId(transactionId);
  const transaction = await transactionCollection(db).findOne(
    { _id: txObjectId, ownerId },
    { projection: { _id: 1 } },
  );
  if (!transaction) throw new NotFoundError('Transaction not found.');

  const existingCount = await receiptCollection(db).countDocuments({
    ownerId,
    transactionId: txObjectId,
  });
  if (existingCount >= maximumReceiptsPerTransaction) {
    throw new InputValidationError(
      `A transaction can hold up to ${maximumReceiptsPerTransaction} receipts.`,
    );
  }

  const validated = validateReceiptUpload(upload);
  const receiptId = new ObjectId();
  const safeOwner = createHash('sha256').update(ownerId).digest('hex').slice(0, 24);
  const storageKey = `receipts/${safeOwner}/${transactionId}/${receiptId.toHexString()}${validated.extension}`;

  await putReceiptObject(storageKey, upload.bytes, validated.contentType);

  const now = new Date();
  const doc: TransactionReceiptDocument = {
    _id: receiptId,
    ownerId,
    transactionId: txObjectId,
    storageKey,
    fileName: validated.fileName,
    contentType: validated.contentType,
    sizeBytes: validated.sizeBytes,
    uploadedBy: actor?.name?.trim() || 'Account owner',
    createdAt: now,
    schemaVersion: 1,
  };
  try {
    await receiptCollection(db).insertOne(doc);
  } catch (error) {
    await deleteReceiptObject(storageKey).catch(() => undefined);
    throw error;
  }

  await recordTransactionAudit(db, {
    ownerId,
    transactionId: txObjectId,
    action: 'receipt_added',
    actor,
    summary: `Attached receipt ${validated.fileName}`,
    changes: [{ field: 'Receipt', before: null, after: validated.fileName }],
    createdAt: now,
  });

  return receiptRecord(doc);
}

export async function getTransactionReceiptForDownload(
  ownerId: string,
  transactionId: string,
  receiptId: string,
): Promise<{ receipt: TransactionReceiptRecord; body: Uint8Array } | null> {
  if (!ObjectId.isValid(transactionId) || !ObjectId.isValid(receiptId)) return null;
  const db = await database();
  const doc = await receiptCollection(db).findOne({
    _id: new ObjectId(receiptId),
    transactionId: new ObjectId(transactionId),
    ownerId,
  });
  if (!doc) return null;
  const object = await getReceiptObject(doc.storageKey);
  if (!object) return null;
  return { receipt: receiptRecord(doc), body: object.body };
}

export async function deleteTransactionReceipt(
  ownerId: string,
  transactionId: string,
  receiptId: string,
  actor?: AuditActor,
): Promise<boolean> {
  if (!ObjectId.isValid(transactionId) || !ObjectId.isValid(receiptId)) return false;
  const db = await database();
  const txObjectId = new ObjectId(transactionId);
  const receiptObjectId = new ObjectId(receiptId);
  const doc = await receiptCollection(db).findOne({
    _id: receiptObjectId,
    transactionId: txObjectId,
    ownerId,
  });
  if (!doc) return false;

  await deleteReceiptObject(doc.storageKey);
  const deleted = await receiptCollection(db).deleteOne({ _id: receiptObjectId, ownerId });
  if (deleted.deletedCount !== 1) return false;

  await recordTransactionAudit(db, {
    ownerId,
    transactionId: txObjectId,
    action: 'receipt_removed',
    actor,
    summary: `Removed receipt ${doc.fileName}`,
    changes: [{ field: 'Receipt', before: doc.fileName, after: null }],
  });
  return true;
}

export async function getProfileSummary(ownerId: string): Promise<ProfileSummary> {
  const db = await database();
  await seedDefaultCategories(db, ownerId);
  const [
    activeAccounts,
    archivedAccounts,
    recycledAccounts,
    activeCategories,
    totalTransactions,
    activeRecurringSchedules,
    activeLoans,
    receiptCount,
  ] = await Promise.all([
    accountCollection(db).countDocuments({ ownerId, archived: false, ...notRecycledAccountFilter }),
    accountCollection(db).countDocuments({ ownerId, archived: true, ...notRecycledAccountFilter }),
    accountCollection(db).countDocuments({ ownerId, recycledAt: { $type: 'date' } }),
    categoryCollection(db).countDocuments({
      ownerId,
      archived: false,
      ...notRecycledAccountFilter,
    }),
    transactionCollection(db).countDocuments({ ownerId }),
    db.collection('recurring_schedules').countDocuments({ ownerId, status: 'active' }),
    loanCollection(db).countDocuments({ ownerId, status: 'active' }),
    receiptCollection(db).countDocuments({ ownerId }),
  ]);

  return {
    activeAccounts,
    archivedAccounts,
    recycledAccounts,
    activeCategories,
    totalTransactions,
    activeRecurringSchedules,
    activeLoans,
    receiptCount,
  };
}

export async function getSuggestions(ownerId: string): Promise<SuggestionsPayload> {
  const db = await database();
  await seedDefaultMerchants(db, ownerId);

  const [accountInstitutions, activeMerchants, recentDescriptions, pastDeductions, pastTags] =
    await Promise.all([
      accountCollection(db)
        .find(
          { ownerId, institution: { $ne: '' }, ...notRecycledAccountFilter },
          { projection: { institution: 1 } },
        )
        .toArray(),
      merchantCollection(db)
        .find(
          { ownerId, archived: false, ...notRecycledAccountFilter },
          { projection: { _id: 1, name: 1, isDefault: 1 } },
        )
        .sort({ isDefault: 1, name: 1 })
        .toArray(),
      transactionCollection(db)
        .find({ ownerId }, { projection: { description: 1 } })
        .sort({ transactionDate: -1, _id: -1 })
        .limit(120)
        .toArray(),
      transactionCollection(db)
        .aggregate<{
          _id: string;
          label: string;
          kind: IncomeDeductionKind;
          payer: IncomeDeductionPayer;
        }>([
          { $match: { ownerId, type: 'income', 'incomeDeductions.0': { $exists: true } } },
          { $unwind: '$incomeDeductions' },
          {
            $group: {
              _id: '$incomeDeductions.normalizedLabel',
              label: { $first: '$incomeDeductions.label' },
              kind: { $first: '$incomeDeductions.kind' },
              payer: { $first: '$incomeDeductions.payer' },
            },
          },
          { $sort: { label: 1 } },
        ])
        .toArray(),
      transactionCollection(db)
        .aggregate<{ _id: string }>([
          { $match: { ownerId, 'tags.0': { $exists: true } } },
          { $unwind: '$tags' },
          { $group: { _id: '$tags' } },
          { $sort: { _id: 1 } },
          { $limit: 50 },
        ])
        .toArray(),
    ]);

  const institutionMap = new Map<string, string>();
  for (const row of accountInstitutions) {
    const trimmed = row.institution?.trim();
    if (!trimmed) continue;
    const key = normalizeName(trimmed);
    if (!institutionMap.has(key)) institutionMap.set(key, trimmed);
  }
  for (const merchant of activeMerchants) {
    if (merchant.isDefault) continue;
    const key = normalizeName(merchant.name);
    if (!institutionMap.has(key)) institutionMap.set(key, merchant.name);
  }

  const descriptionMap = new Map<string, string>();
  for (const row of recentDescriptions) {
    const trimmed = row.description?.trim();
    if (!trimmed) continue;
    const key = normalizeName(trimmed);
    if (!descriptionMap.has(key)) {
      descriptionMap.set(key, trimmed);
      if (descriptionMap.size >= 50) break;
    }
  }

  const deductionMap = new Map<string, DeductionSuggestion>();
  for (const item of pastDeductions) {
    deductionMap.set(item._id, {
      label: item.label,
      kind: item.kind,
      payer: item.payer,
    });
  }
  for (const starter of defaultDeductionSuggestions) {
    const key = normalizeName(starter.label);
    if (!deductionMap.has(key)) {
      deductionMap.set(key, starter);
    }
  }

  return {
    institutions: [...institutionMap.values()].sort((a, b) => a.localeCompare(b)),
    merchants: activeMerchants.map((m) => ({
      id: m._id.toHexString(),
      name: m.name,
      isDefault: m.isDefault,
    })),
    deductions: [...deductionMap.values()],
    descriptions: [...descriptionMap.values()],
    tags: pastTags.map((t) => t._id),
  };
}

export async function voidTransaction(
  ownerId: string,
  id: string,
  reason: string,
  actor?: AuditActor,
): Promise<TransactionDetailRecord | null> {
  if (!ObjectId.isValid(id)) return null;
  const db = await database();
  const transactionId = new ObjectId(id);
  const collection = transactionCollection(db);
  const session: ClientSession = (await getMongoClient()).startSession();
  let found = false;

  try {
    await session.withTransaction(async () => {
      const current = await collection.findOne({ _id: transactionId, ownerId }, { session });
      if (!current) return;
      found = true;
      if (current.voidedAt) {
        throw new ConflictError('This transaction has already been voided.');
      }
      if (current.type === 'loan-payment') {
        throw new ConflictError(
          'Loan payments cannot be voided directly because they adjust loan principal.',
        );
      }
      if (current.type === 'expense' && current.refundedMinorUnits > 0) {
        throw new ConflictError('Void linked refunds before voiding this expense.');
      }

      const now = new Date();
      const trimmedReason = reason.trim();
      if (current.type === 'refund' && current.refundOfTransactionId) {
        await collection.updateOne(
          { _id: current.refundOfTransactionId, ownerId },
          { $inc: { refundedMinorUnits: -current.amountMinorUnits }, $set: { updatedAt: now } },
          { session },
        );
        await recordTransactionAudit(
          db,
          {
            ownerId,
            transactionId: current.refundOfTransactionId,
            action: 'voided',
            actor,
            summary: `Linked refund voided (${formatMoney(current.amountMinorUnits, current.currency)})`,
            changes: [
              {
                field: 'Refund voided',
                before: formatMoney(current.amountMinorUnits, current.currency),
                after: trimmedReason || 'Voided',
              },
            ],
            createdAt: now,
          },
          session,
        );
      }

      await collection.updateOne(
        { _id: transactionId, ownerId },
        { $set: { voidedAt: now, voidReason: trimmedReason || null, updatedAt: now } },
        { session },
      );
      await recordTransactionAudit(
        db,
        {
          ownerId,
          transactionId,
          action: 'voided',
          actor,
          summary: trimmedReason ? `Voided transaction: ${trimmedReason}` : 'Voided transaction',
          changes: [
            { field: 'Status', before: 'Posted', after: 'Voided' },
            ...(trimmedReason ? [{ field: 'Reason', before: null, after: trimmedReason }] : []),
          ],
          createdAt: now,
        },
        session,
      );
    });
  } finally {
    await session.endSession();
  }

  if (!found) return null;
  return getTransactionDetail(ownerId, id);
}

export async function listBudgets(ownerId: string, yearMonth?: string): Promise<BudgetRecord[]> {
  const db = await database();
  const budgets = await budgetCollection(db).find({ ownerId }).sort({ currency: 1 }).toArray();
  if (budgets.length === 0) return [];

  const now = new Date();
  let year = now.getUTCFullYear();
  let month = now.getUTCMonth();
  if (yearMonth && /^\d{4}-\d{2}$/.test(yearMonth)) {
    const [y, m] = yearMonth.split('-').map(Number);
    if (y >= 2000 && y <= 2100 && m >= 1 && m <= 12) {
      year = y;
      month = m - 1;
    }
  }
  const from = new Date(Date.UTC(year, month, 1));
  const endExclusive = new Date(Date.UTC(year, month + 1, 1));

  const categoryIds = budgets.map((b) => b.categoryId);
  const [categories, monthTxs] = await Promise.all([
    categoryCollection(db)
      .find({ ownerId, _id: { $in: categoryIds } })
      .toArray(),
    transactionCollection(db)
      .find(
        {
          ownerId,
          type: { $in: ['expense', 'refund'] },
          transactionDate: { $gte: from, $lt: endExclusive },
          ...notVoidedTransactionFilter,
        },
        { projection: { type: 1, categoryId: 1, splits: 1, amountMinorUnits: 1, currency: 1 } },
      )
      .toArray(),
  ]);

  const catMap = new Map(categories.map((c) => [c._id.toHexString(), c]));
  const spentByKey = new Map<string, number>();
  for (const tx of monthTxs) {
    if (tx.type === 'expense') {
      if (tx.splits?.length) {
        for (const split of tx.splits) {
          const key = `${split.categoryId.toHexString()}:${tx.currency}`;
          spentByKey.set(key, (spentByKey.get(key) ?? 0) + split.amountMinorUnits);
        }
      } else if (tx.categoryId) {
        const key = `${tx.categoryId.toHexString()}:${tx.currency}`;
        spentByKey.set(key, (spentByKey.get(key) ?? 0) + tx.amountMinorUnits);
      }
    } else if (tx.type === 'refund' && tx.categoryId) {
      const key = `${tx.categoryId.toHexString()}:${tx.currency}`;
      spentByKey.set(key, (spentByKey.get(key) ?? 0) - tx.amountMinorUnits);
    }
  }

  return budgets
    .map((b) => {
      const catId = b.categoryId.toHexString();
      const cat = catMap.get(catId);
      const spentMinorUnits = Math.max(0, spentByKey.get(`${catId}:${b.currency}`) ?? 0);
      const remainingMinorUnits = b.monthlyLimitMinorUnits - spentMinorUnits;
      const percentUsed =
        b.monthlyLimitMinorUnits > 0
          ? Math.round((spentMinorUnits / b.monthlyLimitMinorUnits) * 1000) / 10
          : 0;
      return {
        id: b._id.toHexString(),
        categoryId: catId,
        categoryName: cat?.name ?? 'Unavailable category',
        categoryColor: cat?.color ?? 'gray',
        currency: b.currency,
        monthlyLimitMinorUnits: b.monthlyLimitMinorUnits,
        spentMinorUnits,
        remainingMinorUnits,
        percentUsed,
        createdAt: b.createdAt.toISOString(),
        updatedAt: b.updatedAt.toISOString(),
        schemaVersion: b.schemaVersion,
      };
    })
    .sort((a, b) => b.percentUsed - a.percentUsed || a.categoryName.localeCompare(b.categoryName));
}

export async function upsertBudget(
  ownerId: string,
  input: CreateBudgetInput,
): Promise<BudgetRecord> {
  const db = await database();
  const categoryId = new ObjectId(input.categoryId);
  const category = await categoryCollection(db).findOne({
    _id: categoryId,
    ownerId,
    type: 'expense',
    archived: false,
    ...notRecycledAccountFilter,
  });
  if (!category) {
    throw new InputValidationError('Choose an active expense category for this budget.');
  }
  const monthlyLimitMinorUnits = parsePositiveMoneyInput(input.monthlyLimit, input.currency);
  const now = new Date();
  await budgetCollection(db).updateOne(
    { ownerId, categoryId, currency: input.currency },
    {
      $set: { monthlyLimitMinorUnits, updatedAt: now },
      $setOnInsert: {
        _id: new ObjectId(),
        ownerId,
        categoryId,
        currency: input.currency,
        createdAt: now,
        schemaVersion: 1 as const,
      },
    },
    { upsert: true },
  );
  const all = await listBudgets(ownerId);
  return all.find((b) => b.categoryId === input.categoryId && b.currency === input.currency)!;
}

export async function deleteBudget(ownerId: string, id: string): Promise<boolean> {
  if (!ObjectId.isValid(id)) return false;
  const db = await database();
  const deleted = await budgetCollection(db).deleteOne({ _id: new ObjectId(id), ownerId });
  return deleted.deletedCount === 1;
}

export async function listPaycheckTemplates(ownerId: string): Promise<PaycheckTemplateRecord[]> {
  const db = await database();
  const docs = await paycheckTemplateCollection(db).find({ ownerId }).sort({ name: 1 }).toArray();
  if (docs.length === 0) return [];
  const accountIds = docs.map((d) => d.accountId);
  const categoryIds = docs.map((d) => d.categoryId);
  const [accounts, categories] = await Promise.all([
    accountCollection(db)
      .find({ ownerId, _id: { $in: accountIds } })
      .project<{ _id: ObjectId; name: string }>({ _id: 1, name: 1 })
      .toArray(),
    categoryCollection(db)
      .find({ ownerId, _id: { $in: categoryIds } })
      .project<{ _id: ObjectId; name: string }>({ _id: 1, name: 1 })
      .toArray(),
  ]);
  const accMap = new Map(accounts.map((a) => [a._id.toHexString(), a.name]));
  const catMap = new Map(categories.map((c) => [c._id.toHexString(), c.name]));
  return docs.map((doc) => ({
    id: doc._id.toHexString(),
    name: doc.name,
    accountId: doc.accountId.toHexString(),
    accountName: accMap.get(doc.accountId.toHexString()) ?? 'Unavailable account',
    categoryId: doc.categoryId.toHexString(),
    categoryName: catMap.get(doc.categoryId.toHexString()) ?? 'Unavailable category',
    currency: doc.currency,
    netAmountMinorUnits: doc.netAmountMinorUnits,
    grossAmountMinorUnits: doc.grossAmountMinorUnits,
    incomeDeductions: (doc.incomeDeductions ?? []).map((d) => ({
      label: d.label,
      kind: d.kind,
      payer: d.payer,
      amountMinorUnits: d.amountMinorUnits,
    })),
    description: doc.description,
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
    schemaVersion: doc.schemaVersion,
  }));
}

export async function createPaycheckTemplate(
  ownerId: string,
  input: CreatePaycheckTemplateInput,
): Promise<PaycheckTemplateRecord> {
  const db = await database();
  const [account, category] = await Promise.all([
    accountCollection(db).findOne({
      _id: new ObjectId(input.accountId),
      ownerId,
      archived: false,
      ...notRecycledAccountFilter,
    }),
    categoryCollection(db).findOne({
      _id: new ObjectId(input.categoryId),
      ownerId,
      type: 'income',
      archived: false,
      ...notRecycledAccountFilter,
    }),
  ]);
  if (!account) throw new InputValidationError('Choose an active account for this template.');
  if (!category) {
    throw new InputValidationError('Choose an active income category for this template.');
  }

  const netAmountMinorUnits = parsePositiveMoneyInput(input.amount, account.currency);
  const parsedDeductions: IncomeDeductionDocument[] = (input.incomeDeductions ?? []).map((d) => ({
    label: d.label,
    normalizedLabel: normalizeName(d.label),
    kind: d.kind,
    payer: d.payer,
    amountMinorUnits: parsePositiveMoneyInput(d.amount, account.currency),
  }));
  const employeeTotal = parsedDeductions
    .filter((d) => d.payer === 'employee')
    .reduce((sum, d) => sum + d.amountMinorUnits, 0);
  let grossAmountMinorUnits: number | null = null;
  if (input.grossAmount) {
    const parsedGross = parsePositiveMoneyInput(input.grossAmount, account.currency);
    if (parsedGross - employeeTotal !== netAmountMinorUnits) {
      throw new InputValidationError(
        'Gross pay minus employee deductions must equal the net deposit amount.',
      );
    }
    grossAmountMinorUnits = parsedGross;
  } else if (parsedDeductions.length > 0) {
    grossAmountMinorUnits = netAmountMinorUnits + employeeTotal;
  }

  const now = new Date();
  const doc: PaycheckTemplateDocument = {
    _id: new ObjectId(),
    ownerId,
    name: input.name,
    normalizedName: normalizeName(input.name),
    accountId: account._id,
    categoryId: category._id,
    currency: account.currency,
    netAmountMinorUnits,
    grossAmountMinorUnits,
    incomeDeductions: parsedDeductions.length > 0 ? parsedDeductions : null,
    description: input.description,
    createdAt: now,
    updatedAt: now,
    schemaVersion: 1,
  };
  try {
    await paycheckTemplateCollection(db).insertOne(doc);
  } catch (error) {
    if ((error as { code?: number }).code === 11000) {
      throw new ConflictError('A paycheck template with that name already exists.');
    }
    throw error;
  }
  return {
    id: doc._id.toHexString(),
    name: doc.name,
    accountId: account._id.toHexString(),
    accountName: account.name,
    categoryId: category._id.toHexString(),
    categoryName: category.name,
    currency: account.currency,
    netAmountMinorUnits,
    grossAmountMinorUnits,
    incomeDeductions: parsedDeductions.map((d) => ({
      label: d.label,
      kind: d.kind,
      payer: d.payer,
      amountMinorUnits: d.amountMinorUnits,
    })),
    description: doc.description,
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
    schemaVersion: 1,
  };
}

export async function deletePaycheckTemplate(ownerId: string, id: string): Promise<boolean> {
  if (!ObjectId.isValid(id)) return false;
  const db = await database();
  const deleted = await paycheckTemplateCollection(db).deleteOne({
    _id: new ObjectId(id),
    ownerId,
  });
  return deleted.deletedCount === 1;
}

export async function importCsvTransactions(
  ownerId: string,
  rows: CsvImportRowInput[],
  actor?: AuditActor,
): Promise<CsvImportResult> {
  const db = await database();
  const txCollection = transactionCollection(db);
  let imported = 0;
  let skippedDuplicates = 0;
  const errors: Array<{ row: number; error: string }> = [];

  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i];
    try {
      const account = await accountCollection(db).findOne({
        _id: new ObjectId(row.accountId),
        ownerId,
        archived: false,
        ...notRecycledAccountFilter,
      });
      if (!account) throw new InputValidationError('Account not found or inactive.');
      const amountMinorUnits = parsePositiveMoneyInput(row.amount, account.currency);

      const existing = await txCollection.findOne(
        {
          ownerId,
          accountId: account._id,
          type: row.type,
          amountMinorUnits,
          transactionDate: row.transactionDate,
          description: row.description,
          ...notVoidedTransactionFilter,
        },
        { projection: { _id: 1 } },
      );
      if (existing) {
        skippedDuplicates += 1;
        continue;
      }

      const key = createHash('sha256')
        .update(
          `csv:${ownerId}:${i}:${row.accountId}:${row.type}:${row.amount}:${row.description}:${row.transactionDate.toISOString()}`,
        )
        .digest('hex');
      const uuidKey = `${key.slice(0, 8)}-${key.slice(8, 12)}-4${key.slice(13, 16)}-a${key.slice(17, 20)}-${key.slice(20, 32)}`;

      await createTransaction(
        ownerId,
        {
          type: row.type,
          accountId: row.accountId,
          categoryId: row.categoryId,
          ...(row.merchantName ? { merchantName: row.merchantName } : {}),
          amount: row.amount,
          description: row.description,
          notes: row.notes ?? '',
          ...(row.flag ? { flag: row.flag } : {}),
          ...(row.tags?.length ? { tags: row.tags } : {}),
          transactionDate: row.transactionDate,
        },
        uuidKey,
        actor,
      );
      imported += 1;
    } catch (rowError) {
      errors.push({
        row: i + 1,
        error: rowError instanceof Error ? rowError.message : 'Could not import row.',
      });
    }
  }

  return { imported, skippedDuplicates, errors };
}

function escapeCsvCell(raw: string | number | null | undefined): string {
  const str = raw === null || raw === undefined ? '' : String(raw);
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export async function exportTransactionsCsv(
  ownerId: string,
  filters: TransactionFilters = {},
): Promise<string> {
  const db = await database();
  const query: Document = { ownerId };
  if (filters.type) query.type = filters.type;
  if (filters.accountId && ObjectId.isValid(filters.accountId)) {
    const accountId = new ObjectId(filters.accountId);
    query.$or = [{ accountId }, { destinationAccountId: accountId }];
  }
  if (filters.categoryId && ObjectId.isValid(filters.categoryId)) {
    query.categoryId = new ObjectId(filters.categoryId);
  }
  if (filters.merchantId && ObjectId.isValid(filters.merchantId)) {
    query.merchantId = new ObjectId(filters.merchantId);
  }
  if (filters.flag) query.flag = filters.flag;
  if (filters.tag) {
    query.tags = new RegExp(`^${filters.tag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');
  }
  if (filters.paymentMethod) {
    query.paymentMethod = filters.paymentMethod;
  }
  if (filters.from || filters.to) {
    query.transactionDate = {
      ...(filters.from ? { $gte: filters.from } : {}),
      ...(filters.to ? { $lt: filters.to } : {}),
    };
  }
  const search = filters.query?.trim();
  if (search) {
    const pattern = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    query.$and = [{ $or: [{ description: pattern }, { notes: pattern }] }];
  }
  const documents = await transactionCollection(db)
    .find(query)
    .sort({ transactionDate: -1, _id: -1 })
    .limit(10_000)
    .toArray();
  const transactions = await populateTransactionRecords(db, ownerId, documents);
  const header = [
    'Date',
    'Time',
    'Type',
    'Status',
    'Account',
    'Destination Account',
    'Category',
    'Merchant',
    'Description',
    'Amount',
    'Gross Amount',
    'Currency',
    'Payment Method',
    'Flag',
    'Tags',
    'Notes',
  ];
  const lines = [header.map(escapeCsvCell).join(',')];
  for (const tx of transactions) {
    lines.push(
      [
        tx.transactionDate,
        tx.transactionTime ?? '',
        tx.type,
        tx.voidedAt ? 'Voided' : 'Posted',
        tx.accountName,
        tx.destinationAccountName ?? '',
        tx.splits.length > 0
          ? tx.splits
              .map((s) => `${s.categoryName} (${formatMoney(s.amountMinorUnits, tx.currency)})`)
              .join('; ')
          : (tx.categoryName ?? ''),
        tx.merchantName ?? '',
        tx.description,
        formatMoney(tx.amountMinorUnits, tx.currency),
        tx.grossAmountMinorUnits !== null ? formatMoney(tx.grossAmountMinorUnits, tx.currency) : '',
        tx.currency,
        tx.paymentMethod ? paymentMethodLabels[tx.paymentMethod] : '',
        tx.flag ?? '',
        tx.tags.join('; '),
        tx.notes.replace(/\r?\n/g, ' '),
      ]
        .map(escapeCsvCell)
        .join(','),
    );
  }
  return lines.join('\r\n');
}

export async function exportTaxSummaryCsv(ownerId: string, year: number): Promise<string> {
  const db = await database();
  const from = new Date(Date.UTC(year, 0, 1));
  const endExclusive = new Date(Date.UTC(year + 1, 0, 1));
  const incomeDocs = await transactionCollection(db)
    .find({
      ownerId,
      type: 'income',
      transactionDate: { $gte: from, $lt: endExclusive },
      ...notVoidedTransactionFilter,
    })
    .sort({ transactionDate: 1 })
    .toArray();

  const header = ['Year', 'Currency', 'Item', 'Kind', 'Share', 'Total Amount', 'Count'];
  const totals = new Map<
    string,
    { currency: string; label: string; kind: string; payer: string; amount: number; count: number }
  >();

  for (const doc of incomeDocs) {
    const grossKey = `${doc.currency}:__gross`;
    const g = totals.get(grossKey) ?? {
      currency: doc.currency,
      label: 'Gross income',
      kind: 'income',
      payer: 'employee',
      amount: 0,
      count: 0,
    };
    g.amount += doc.grossAmountMinorUnits ?? doc.amountMinorUnits;
    g.count += 1;
    totals.set(grossKey, g);

    const netKey = `${doc.currency}:__net`;
    const n = totals.get(netKey) ?? {
      currency: doc.currency,
      label: 'Net deposited income',
      kind: 'income',
      payer: 'employee',
      amount: 0,
      count: 0,
    };
    n.amount += doc.amountMinorUnits;
    n.count += 1;
    totals.set(netKey, n);

    for (const d of doc.incomeDeductions ?? []) {
      const key = `${doc.currency}:${d.payer}:${d.kind}:${d.normalizedLabel}`;
      const existing = totals.get(key) ?? {
        currency: doc.currency,
        label: d.label,
        kind: d.kind,
        payer: d.payer,
        amount: 0,
        count: 0,
      };
      existing.amount += d.amountMinorUnits;
      existing.count += 1;
      totals.set(key, existing);
    }
  }

  const lines = [header.map(escapeCsvCell).join(',')];
  for (const row of totals.values()) {
    lines.push(
      [
        year,
        row.currency,
        row.label,
        row.kind,
        row.payer === 'employer' ? 'Employer' : 'My share',
        formatMoney(row.amount, row.currency),
        row.count,
      ]
        .map(escapeCsvCell)
        .join(','),
    );
  }
  return lines.join('\r\n');
}

type AccountMonthReconciliationDocument = {
  _id: ObjectId;
  ownerId: string;
  accountId: ObjectId;
  yearMonth: string;
  status: 'open' | 'done';
  expectedOpeningMinorUnits: number | null;
  expectedClosingMinorUnits: number | null;
  anchorDateTime: string | null;
  notes: string;
  markedDoneAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  schemaVersion: 1;
};

function reconciliationCollection(db: Db): Collection<AccountMonthReconciliationDocument> {
  return db.collection<AccountMonthReconciliationDocument>('account_month_reconciliations');
}

export async function getAccountTimeline(
  ownerId: string,
  accountId: string,
  options: { limit?: number; beforeMonth?: string } = {},
): Promise<AccountTimelineReport | null> {
  if (!ObjectId.isValid(accountId)) return null;
  const db = await database();
  const accObjectId = new ObjectId(accountId);
  const accountDoc = await accountCollection(db).findOne({
    _id: accObjectId,
    ownerId,
    ...notRecycledAccountFilter,
  });
  if (!accountDoc) return null;

  const [hydratedList, monthlyAgg, reconDocs, flaggedDocs, transferDocs, statementDocs] =
    await Promise.all([
      hydrateAccountRecords(db, ownerId, [accountDoc]),
      transactionCollection(db)
        .aggregate<{
          _id: string;
          inflowMinorUnits: number;
          outflowMinorUnits: number;
          transactionCount: number;
        }>([
          {
            $match: {
              ownerId,
              $and: [
                { $or: [{ accountId: accObjectId }, { destinationAccountId: accObjectId }] },
                notVoidedTransactionFilter,
              ],
            },
          },
          {
            $project: {
              yearMonth: { $dateToString: { format: '%Y-%m', date: '$transactionDate' } },
              inflow: {
                $cond: [
                  {
                    $or: [
                      {
                        $and: [
                          { $eq: ['$accountId', accObjectId] },
                          { $in: ['$type', ['income', 'refund', 'card-payment']] },
                        ],
                      },
                      {
                        $and: [
                          { $eq: ['$destinationAccountId', accObjectId] },
                          { $eq: ['$type', 'transfer'] },
                        ],
                      },
                    ],
                  },
                  '$amountMinorUnits',
                  0,
                ],
              },
              outflow: {
                $cond: [
                  {
                    $and: [
                      { $eq: ['$accountId', accObjectId] },
                      { $in: ['$type', ['expense', 'transfer', 'loan-payment']] },
                    ],
                  },
                  '$amountMinorUnits',
                  0,
                ],
              },
            },
          },
          {
            $group: {
              _id: '$yearMonth',
              inflowMinorUnits: { $sum: '$inflow' },
              outflowMinorUnits: { $sum: '$outflow' },
              transactionCount: { $sum: 1 },
            },
          },
          { $sort: { _id: 1 } },
        ])
        .toArray(),
      reconciliationCollection(db)
        .find({ ownerId, accountId: accObjectId })
        .sort({ yearMonth: 1 })
        .toArray(),
      transactionCollection(db)
        .find(
          {
            ownerId,
            flag: { $type: 'string' },
            $and: [
              { $or: [{ accountId: accObjectId }, { destinationAccountId: accObjectId }] },
              notVoidedTransactionFilter,
            ],
          },
          {
            projection: {
              _id: 1,
              description: 1,
              amountMinorUnits: 1,
              type: 1,
              transactionDate: 1,
              flag: 1,
              notes: 1,
            },
          },
        )
        .sort({ transactionDate: -1 })
        .limit(120)
        .toArray(),
      transactionCollection(db)
        .find(
          {
            ownerId,
            type: { $in: ['transfer', 'card-payment'] },
            $and: [
              { $or: [{ accountId: accObjectId }, { destinationAccountId: accObjectId }] },
              notVoidedTransactionFilter,
            ],
          },
          {
            projection: {
              _id: 1,
              type: 1,
              accountId: 1,
              destinationAccountId: 1,
              amountMinorUnits: 1,
              description: 1,
              transactionDate: 1,
            },
          },
        )
        .sort({ transactionDate: -1 })
        .limit(160)
        .toArray(),
      db
        .collection<{
          _id: ObjectId;
          ownerId: string;
          accountId: ObjectId;
          yearMonth: string;
          storageKey: string;
          fileName: string;
          contentType: string;
          sizeBytes: number;
          uploadedBy: string;
          createdAt: Date;
          schemaVersion: 1;
        }>('account_month_statements')
        .find({ ownerId, accountId: accObjectId })
        .sort({ createdAt: -1 })
        .toArray(),
    ]);

  const statementsByMonth = new Map<string, AccountMonthStatementRecord[]>();
  for (const s of statementDocs) {
    const list = statementsByMonth.get(s.yearMonth) ?? [];
    list.push({
      id: s._id.toHexString(),
      accountId: s.accountId.toHexString(),
      yearMonth: s.yearMonth,
      fileName: s.fileName,
      contentType: s.contentType,
      sizeBytes: s.sizeBytes,
      uploadedBy: s.uploadedBy,
      createdAt: s.createdAt.toISOString(),
      schemaVersion: 1,
    });
    statementsByMonth.set(s.yearMonth, list);
  }

  const flaggedByMonth = new Map<
    string,
    Array<{
      id: string;
      description: string;
      amountMinorUnits: number;
      type: TransactionDocument['type'];
      transactionDate: string;
      flag: TransactionFlag;
      hasNotes: boolean;
    }>
  >();
  for (const doc of flaggedDocs) {
    if (!doc.flag) continue;
    const ym = doc.transactionDate.toISOString().slice(0, 7);
    const list = flaggedByMonth.get(ym) ?? [];
    if (list.length < 10) {
      list.push({
        id: doc._id.toHexString(),
        description: doc.description,
        amountMinorUnits: doc.amountMinorUnits,
        type: doc.type,
        transactionDate: doc.transactionDate.toISOString().slice(0, 10),
        flag: doc.flag,
        hasNotes: Boolean(doc.notes?.trim()),
      });
      flaggedByMonth.set(ym, list);
    }
  }

  const counterpartyIds = [
    ...new Set(
      transferDocs
        .map((doc) => {
          if (doc.type !== 'transfer') return null;
          const otherId = doc.accountId.equals(accObjectId)
            ? doc.destinationAccountId
            : doc.accountId;
          return otherId ? otherId.toHexString() : null;
        })
        .filter((id): id is string => id !== null),
    ),
  ].map((id) => new ObjectId(id));

  const counterpartyAccounts =
    counterpartyIds.length > 0
      ? await accountCollection(db)
          .find({ _id: { $in: counterpartyIds }, ownerId }, { projection: { _id: 1, name: 1 } })
          .toArray()
      : [];
  const counterpartyNameById = new Map(
    counterpartyAccounts.map((acc) => [acc._id.toHexString(), acc.name]),
  );

  const transfersByMonth = new Map<string, TimelineTransferItem[]>();
  for (const doc of transferDocs) {
    const ym = doc.transactionDate.toISOString().slice(0, 7);
    const list = transfersByMonth.get(ym) ?? [];
    if (list.length < 15) {
      const isOut = doc.type === 'transfer' && doc.accountId.equals(accObjectId);
      const otherId =
        doc.type === 'transfer' ? (isOut ? doc.destinationAccountId : doc.accountId) : null;
      list.push({
        id: doc._id.toHexString(),
        description: doc.description,
        amountMinorUnits: doc.amountMinorUnits,
        direction: isOut ? 'out' : 'in',
        type: doc.type === 'card-payment' ? 'card-payment' : 'transfer',
        counterpartyName: otherId
          ? (counterpartyNameById.get(otherId.toHexString()) ?? null)
          : null,
        transactionDate: doc.transactionDate.toISOString().slice(0, 10),
      });
      transfersByMonth.set(ym, list);
    }
  }

  const now = new Date();
  const todayYearMonth = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;

  return buildAccountTimeline(
    hydratedList[0],
    monthlyAgg.map((row) => ({
      yearMonth: row._id,
      inflowMinorUnits: row.inflowMinorUnits,
      outflowMinorUnits: row.outflowMinorUnits,
      transactionCount: row.transactionCount,
      flaggedItems: flaggedByMonth.get(row._id) ?? [],
      transferItems: transfersByMonth.get(row._id) ?? [],
    })),
    reconDocs.map((doc) => ({
      yearMonth: doc.yearMonth,
      status: doc.status,
      expectedOpeningMinorUnits: doc.expectedOpeningMinorUnits,
      expectedClosingMinorUnits: doc.expectedClosingMinorUnits,
      anchorDateTime: doc.anchorDateTime,
      notes: doc.notes,
      markedDoneAt: doc.markedDoneAt ? doc.markedDoneAt.toISOString() : null,
    })),
    todayYearMonth,
    { ...options, statementsByMonth },
  );
}

type AccountMonthStatementDocument = {
  _id: ObjectId;
  ownerId: string;
  accountId: ObjectId;
  yearMonth: string;
  storageKey: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  uploadedBy: string;
  createdAt: Date;
  schemaVersion: 1;
};

function statementCollection(db: Db): Collection<AccountMonthStatementDocument> {
  return db.collection<AccountMonthStatementDocument>('account_month_statements');
}

export async function addAccountMonthStatement(
  ownerId: string,
  accountId: string,
  yearMonth: string,
  upload: { fileName: string; declaredMimeType: string; bytes: Uint8Array },
  actor?: AuditActor,
): Promise<AccountMonthStatementRecord> {
  if (!ObjectId.isValid(accountId)) {
    throw new InputValidationError('Choose a valid account.');
  }
  if (!/^\d{4}-\d{2}$/.test(yearMonth)) {
    throw new InputValidationError('Choose a valid month (YYYY-MM).');
  }
  const db = await database();
  const accObjectId = new ObjectId(accountId);
  const account = await accountCollection(db).findOne(
    { _id: accObjectId, ownerId, ...notRecycledAccountFilter },
    { projection: { _id: 1 } },
  );
  if (!account) throw new NotFoundError('Account not found.');

  const existingCount = await statementCollection(db).countDocuments({
    ownerId,
    accountId: accObjectId,
    yearMonth,
  });
  if (existingCount >= maximumStatementsPerMonth) {
    throw new InputValidationError(
      `Each month can hold up to ${maximumStatementsPerMonth} statements.`,
    );
  }

  const validated = validateStatementUpload(upload);
  const statementId = new ObjectId();
  const safeOwner = createHash('sha256').update(ownerId).digest('hex').slice(0, 24);
  const storageKey = `statements/${safeOwner}/${accountId}/${yearMonth}/${statementId.toHexString()}${validated.extension}`;

  await putReceiptObject(storageKey, upload.bytes, validated.contentType);

  const now = new Date();
  const doc: AccountMonthStatementDocument = {
    _id: statementId,
    ownerId,
    accountId: accObjectId,
    yearMonth,
    storageKey,
    fileName: validated.fileName,
    contentType: validated.contentType,
    sizeBytes: validated.sizeBytes,
    uploadedBy: actor?.name?.trim() || 'Account owner',
    createdAt: now,
    schemaVersion: 1,
  };
  try {
    await statementCollection(db).insertOne(doc);
  } catch (error) {
    await deleteReceiptObject(storageKey).catch(() => undefined);
    throw error;
  }

  return {
    id: doc._id.toHexString(),
    accountId: doc.accountId.toHexString(),
    yearMonth: doc.yearMonth,
    fileName: doc.fileName,
    contentType: doc.contentType,
    sizeBytes: doc.sizeBytes,
    uploadedBy: doc.uploadedBy,
    createdAt: doc.createdAt.toISOString(),
    schemaVersion: 1,
  };
}

export async function getAccountMonthStatementForDownload(
  ownerId: string,
  statementId: string,
): Promise<{ statement: AccountMonthStatementRecord; body: Uint8Array } | null> {
  if (!ObjectId.isValid(statementId)) return null;
  const db = await database();
  const doc = await statementCollection(db).findOne({
    _id: new ObjectId(statementId),
    ownerId,
  });
  if (!doc) return null;
  const obj = await getReceiptObject(doc.storageKey);
  if (!obj) return null;
  return {
    statement: {
      id: doc._id.toHexString(),
      accountId: doc.accountId.toHexString(),
      yearMonth: doc.yearMonth,
      fileName: doc.fileName,
      contentType: doc.contentType,
      sizeBytes: doc.sizeBytes,
      uploadedBy: doc.uploadedBy,
      createdAt: doc.createdAt.toISOString(),
      schemaVersion: 1,
    },
    body: obj.body,
  };
}

export async function deleteAccountMonthStatement(
  ownerId: string,
  statementId: string,
): Promise<boolean> {
  if (!ObjectId.isValid(statementId)) return false;
  const db = await database();
  const doc = await statementCollection(db).findOneAndDelete({
    _id: new ObjectId(statementId),
    ownerId,
  });
  if (!doc) return false;
  await deleteReceiptObject(doc.storageKey).catch(() => undefined);
  return true;
}

export async function upsertAccountMonthReconciliation(
  ownerId: string,
  input: UpsertMonthReconciliationInput,
): Promise<AccountMonthReconciliationRecord> {
  const db = await database();
  const accObjectId = new ObjectId(input.accountId);
  const account = await accountCollection(db).findOne({
    _id: accObjectId,
    ownerId,
    ...notRecycledAccountFilter,
  });
  if (!account) {
    throw new InputValidationError('Choose a valid account.');
  }
  const rawOpening =
    input.expectedOpening !== null && input.expectedOpening !== undefined
      ? parseMoneyInput(input.expectedOpening, account.currency)
      : null;
  const rawClosing =
    input.expectedClosing !== null && input.expectedClosing !== undefined
      ? parseMoneyInput(input.expectedClosing, account.currency)
      : null;
  const expectedOpeningMinorUnits =
    rawOpening !== null && account.type === 'credit-card' ? -Math.abs(rawOpening) : rawOpening;
  const expectedClosingMinorUnits =
    rawClosing !== null && account.type === 'credit-card' ? -Math.abs(rawClosing) : rawClosing;

  const now = new Date();
  const markedDoneAt = input.status === 'done' ? now : null;
  await reconciliationCollection(db).updateOne(
    { ownerId, accountId: accObjectId, yearMonth: input.yearMonth },
    {
      $set: {
        status: input.status,
        expectedOpeningMinorUnits,
        expectedClosingMinorUnits,
        anchorDateTime: input.anchorDateTime ?? null,
        notes: input.notes ?? '',
        markedDoneAt,
        updatedAt: now,
      },
      $setOnInsert: {
        _id: new ObjectId(),
        ownerId,
        accountId: accObjectId,
        yearMonth: input.yearMonth,
        createdAt: now,
        schemaVersion: 1 as const,
      },
    },
    { upsert: true },
  );

  const saved = (await reconciliationCollection(db).findOne({
    ownerId,
    accountId: accObjectId,
    yearMonth: input.yearMonth,
  }))!;
  return {
    id: saved._id.toHexString(),
    accountId: saved.accountId.toHexString(),
    yearMonth: saved.yearMonth,
    status: saved.status,
    expectedOpeningMinorUnits: saved.expectedOpeningMinorUnits,
    expectedClosingMinorUnits: saved.expectedClosingMinorUnits,
    anchorDateTime: saved.anchorDateTime,
    notes: saved.notes,
    markedDoneAt: saved.markedDoneAt ? saved.markedDoneAt.toISOString() : null,
    createdAt: saved.createdAt.toISOString(),
    updatedAt: saved.updatedAt.toISOString(),
    schemaVersion: saved.schemaVersion,
  };
}

export function exportCsvImportTemplate(): string {
  return 'Date,Time,Type,Description,Amount,Merchant,Category,Flag,Tags,Notes\r\n';
}

export async function exportCsvImportGuideMarkdown(ownerId: string): Promise<string> {
  const [categories, merchants, suggestions] = await Promise.all([
    listCategories(ownerId, false),
    listMerchants(ownerId, false),
    getSuggestions(ownerId),
  ]);

  const expenseCategories = categories
    .filter((c) => c.type === 'expense')
    .map((c) => `\`${c.name}\``)
    .join(', ');
  const incomeCategories = categories
    .filter((c) => c.type === 'income')
    .map((c) => `\`${c.name}\``)
    .join(', ');
  const merchantNames = merchants.map((m) => `\`${m.name}\``).join(', ');
  const tagNames =
    suggestions.tags.length > 0
      ? suggestions.tags.map((t) => `\`${t}\``).join(', ')
      : '_None yet — add any short labels separated by `;` (e.g. `warranty; work-trip`)._';

  const generatedDate = new Date().toISOString().slice(0, 10);

  return [
    '# FinTrack CSV Import Specification (Personalized for Your Workspace)',
    '',
    `> Generated on ${generatedDate} with your active categories, merchants, and tags.`,
    '',
    'Use this specification when converting bank statements, credit card statements, or spreadsheets into a CSV ready for FinTrack **Transactions → Import CSV**.',
    '',
    '---',
    '',
    '## 1. Exact CSV Header Row',
    '',
    '```csv',
    'Date,Time,Type,Description,Amount,Merchant,Category,Flag,Tags,Notes',
    '```',
    '',
    '- File encoding: **UTF-8** (`.csv`)',
    '- Delimiter: **Comma (`,`)** — quote any cell containing commas or quotes (`"..."`), escaping inner quotes as `""`.',
    '- Maximum rows per upload: **500 rows** (split larger statements into multiple files of up to 500 rows).',
    '',
    '---',
    '',
    '## 2. Column Reference',
    '',
    '| Column | Required | Format & Rules | Examples |',
    '| :--- | :--- | :--- | :--- |',
    '| `Date` | **Yes** | `YYYY-MM-DD` (preferred) or `MM/DD/YYYY`. Real calendar date, **not in the future**. | `2026-11-14`, `11/14/2026` |',
    '| `Time` | Optional | 24-hour time `HH:MM` (orders same-day entries chronologically). Leave blank if unknown. | `09:15`, `14:35`, `20:05` |',
    '| `Type` | Optional | `expense` or `income` (case-insensitive). If blank, negative amounts import as `expense` and positive as `income`. | `expense`, `income` |',
    '| `Description` | **Yes** | Plain text, 1–120 characters. | `Weekly groceries`, `Biweekly paycheck` |',
    '| `Amount` | **Yes** | Positive decimal (up to 2 decimals for USD/EUR/GBP/CAD/INR, 0 for JPY). No currency symbol needed. | `42.50`, `3200.00` |',
    '| `Merchant` | Optional | Store/vendor name (1–80 chars) for `expense` rows. Matched case-insensitively or created if new; use `Other` if unknown. | `Walmart`, `Target`, `Other` |',
    '| `Category` | Optional | Exact active category name for that type (case-insensitive). Falls back to the Import UI default if blank or unmatched. | `Groceries`, `Salary` |',
    '| `Flag` | Optional | Empty or one of: `flagged`, `needs-review`, `reconciled`, `tax-deductible`, `reimbursable`, `disputed`. | `needs-review`, `reimbursable` |',
    '| `Tags` | Optional | Up to 10 short labels (max 32 chars each) separated by **semicolons (`;`)** or pipes (`|`). | `home-office; warranty` |',
    '| `Notes` | Optional | Free-text or Markdown notes (up to 4,000 chars). | `Order #12345 - electronics` |',
    '',
    '---',
    '',
    '## 3. Your Active Categories, Merchants & Tags',
    '',
    '### Expense Categories',
    expenseCategories || '_No active expense categories._',
    '',
    '### Income Categories',
    incomeCategories || '_No active income categories._',
    '',
    '### Saved Merchants',
    merchantNames || '`Other`',
    '',
    '### Existing Tags',
    tagNames,
    '',
    '---',
    '',
    '## 4. Rules & Duplicate Protection',
    '',
    '1. **Exclude internal transfers & credit card payments** — record transfers directly in FinTrack so spending/income totals stay accurate.',
    '2. **Duplicate skipping**: Rows matching an existing non-voided entry with the same **Account + Date + Type + Amount + Description** are skipped automatically.',
    '3. **Past months & Timeline**: Import statements in any order and verify balances per account on the **Timeline** page.',
    '',
    '---',
    '',
    '## 5. Valid Example CSV',
    '',
    '```csv',
    'Date,Time,Type,Description,Amount,Merchant,Category,Flag,Tags,Notes',
    '2026-11-02,10:15,expense,Weekly groceries,84.35,Walmart,Groceries,,,Produce and pantry items',
    '2026-11-05,14:40,expense,Desk lamp and cables,49.99,Amazon,Shopping,reimbursable,home-office; warranty,Keep receipt for reimbursement',
    '2026-11-08,08:30,expense,Coffee with team,14.50,Starbucks,Dining,needs-review,,Check tip amount on statement',
    '2026-11-15,09:00,income,Biweekly paycheck,3250.00,,Salary,reconciled,payroll,Direct deposit',
    '```',
    '',
    '---',
    '',
    '## 6. Prompt Template for External AI Tools',
    '',
    'Copy and paste this prompt along with your raw bank/card statement:',
    '',
    '> Convert the attached statement into a valid UTF-8 CSV following the FinTrack CSV Import Specification above:',
    '> - Exact header: `Date,Time,Type,Description,Amount,Merchant,Category,Flag,Tags,Notes`',
    '> - `Date` in `YYYY-MM-DD` format (no future dates) and optional `Time` in 24-hour `HH:MM` format when available.',
    '> - `Type` must be `expense` or `income`; `Amount` must be a positive decimal with no currency symbol.',
    '> - Prefer my saved Merchant names and active Category names listed in Section 3 above.',
    '> - Separate multiple `Tags` with semicolons (`;`).',
    '> - Exclude internal credit-card payments and account-to-account transfers.',
    '> - Output only the raw CSV inside a code block.',
    '',
  ].join('\n');
}
