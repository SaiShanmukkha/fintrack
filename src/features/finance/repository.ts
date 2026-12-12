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
  putReceiptObject,
  validateReceiptUpload,
} from './receipt-storage';
import {
  defaultCategories,
  type AccountDetailSummary,
  type AccountRecord,
  type CategoryRecord,
  type CreateLoanInput,
  type CreateLoanPaymentInput,
  type CreateAccountInput,
  type CreateCategoryInput,
  type CreateRefundInput,
  type CreateRecurringScheduleInput,
  type CreateTransactionInput,
  type LoanInterestMethod,
  type LoanRecord,
  type LoanStatus,
  type ProfileSummary,
  type RecurringScheduleRecord,
  type RecurringStatus,
  type TransactionAuditAction,
  type TransactionAuditChange,
  type TransactionAuditEntry,
  type TransactionDetailRecord,
  type TransactionFilters,
  type TransactionReceiptRecord,
  type TransactionRecord,
  type UpdateAccountInput,
  type UpdateTransactionInput,
} from './types';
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
  createdAt: Date;
  updatedAt: Date;
  schemaVersion: 1;
};

type TransactionDocument = {
  _id: ObjectId;
  ownerId: string;
  type: 'income' | 'expense' | 'transfer' | 'refund' | 'loan-payment';
  idempotencyKey: string;
  idempotencyFingerprint: string;
  accountId: ObjectId;
  destinationAccountId: ObjectId | null;
  categoryId: ObjectId | null;
  refundOfTransactionId: ObjectId | null;
  refundedMinorUnits: number;
  recurringScheduleId: ObjectId | null;
  recurringDueDate: Date | null;
  loanId: ObjectId | null;
  principalMinorUnits: number;
  interestMinorUnits: number;
  amountMinorUnits: number;
  currency: string;
  description: string;
  notes: string;
  transactionDate: Date;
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
    amount: input.amount,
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
  if (date > utcToday()) throw new InputValidationError(`${label} cannot be in the future.`);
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
  const movements = await transactionCollection(db)
    .aggregate<{ _id: ObjectId; netMinorUnits: number; txCount: number }>([
      { $match: { ownerId } },
      {
        $project: {
          effects: [
            {
              accountId: '$accountId',
              delta: {
                $cond: [
                  { $in: ['$type', ['income', 'refund']] },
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
          netMinorUnits: { $sum: '$effects.delta' },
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
      currentBalanceMinorUnits,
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
      { $match: { ownerId, $or: [{ accountId }, { destinationAccountId: accountId }] } },
      {
        $project: {
          inflow: {
            $cond: [
              {
                $or: [
                  {
                    $and: [
                      { $eq: ['$accountId', accountId] },
                      { $in: ['$type', ['income', 'refund']] },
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
  const document: AccountDocument = {
    _id: new ObjectId(),
    ownerId,
    ...input,
    normalizedName: normalizeName(input.name),
    archived: false,
    recycledAt: null,
    createdAt: now,
    updatedAt: now,
    schemaVersion: 1 as const,
  };
  await accountCollection(db).insertOne(document);
  return {
    id: document._id.toHexString(),
    name: input.name,
    institution: input.institution,
    type: input.type,
    currency: input.currency,
    openingBalanceMinorUnits: input.openingBalanceMinorUnits,
    currentBalanceMinorUnits: input.openingBalanceMinorUnits,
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
  const result = await accountCollection(db).updateOne(
    { _id: new ObjectId(id), ownerId, ...notRecycledAccountFilter },
    { $set: { archived, updatedAt: new Date() } },
  );
  return result.matchedCount === 1;
}

export async function moveAccountToRecycleBin(ownerId: string, id: string): Promise<boolean> {
  if (!ObjectId.isValid(id)) return false;
  const db = await database();
  const now = new Date();
  const result = await accountCollection(db).updateOne(
    { _id: new ObjectId(id), ownerId, ...notRecycledAccountFilter },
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

export async function listCategories(
  ownerId: string,
  includeArchived = false,
): Promise<CategoryRecord[]> {
  const db = await database();
  await seedDefaultCategories(db, ownerId);
  const query: Document = { ownerId };
  if (!includeArchived) query.archived = false;
  const documents = await categoryCollection(db).find(query).sort({ type: 1, name: 1 }).toArray();
  return documents.map((document) => {
    return {
      id: document._id.toHexString(),
      name: document.name,
      type: document.type,
      icon: document.icon,
      color: document.color,
      isDefault: document.isDefault,
      archived: document.archived,
      createdAt: document.createdAt.toISOString(),
      updatedAt: document.updatedAt.toISOString(),
      schemaVersion: document.schemaVersion,
    };
  });
}

export async function createCategory(
  ownerId: string,
  input: CreateCategoryInput,
): Promise<CategoryRecord> {
  const db = await database();
  const now = new Date();
  const document = {
    _id: new ObjectId(),
    ownerId,
    ...input,
    normalizedName: normalizeName(input.name),
    isDefault: false,
    archived: false,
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
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
    schemaVersion: 1,
  };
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
  receiptCounts: Map<string, number> = new Map(),
): TransactionRecord {
  const accountId = document.accountId.toHexString();
  const destinationAccountId = document.destinationAccountId?.toHexString() ?? null;
  const categoryId = document.categoryId?.toHexString() ?? null;
  const loanId = document.loanId?.toHexString() ?? null;
  const id = document._id.toHexString();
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
    refundOfTransactionId: document.refundOfTransactionId?.toHexString() ?? null,
    refundedMinorUnits: document.refundedMinorUnits,
    recurringScheduleId: document.recurringScheduleId?.toHexString() ?? null,
    recurringDueDate: document.recurringDueDate ? dateOnly(document.recurringDueDate) : null,
    loanId,
    loanName: loanId ? (loanNames.get(loanId) ?? 'Unavailable loan') : null,
    principalMinorUnits: document.principalMinorUnits,
    interestMinorUnits: document.interestMinorUnits,
    amountMinorUnits: document.amountMinorUnits,
    currency: document.currency,
    description: document.description,
    notes: document.notes,
    transactionDate: document.transactionDate.toISOString().slice(0, 10),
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
    });
    if (!category)
      throw new InputValidationError('Choose an active category for this transaction.');
  }

  const amountMinorUnits = parsePositiveMoneyInput(input.amount, sourceAccount.currency);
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
    refundOfTransactionId: null,
    refundedMinorUnits: 0,
    recurringScheduleId: null,
    recurringDueDate: null,
    loanId: null,
    principalMinorUnits: 0,
    interestMinorUnits: 0,
    amountMinorUnits,
    currency: sourceAccount.currency,
    description: input.description,
    notes: input.notes,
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
  const categoryNames = new Map<string, string>();
  if (category && categoryId) categoryNames.set(categoryId.toHexString(), category.name);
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
      { field: 'Account', before: null, after: sourceAccount.name },
      ...(destinationAccount
        ? [{ field: 'Destination account', before: null, after: destinationAccount.name }]
        : []),
      ...(category ? [{ field: 'Category', before: null, after: category.name }] : []),
      { field: 'Date', before: null, after: dateOnly(input.transactionDate) },
      ...(input.notes ? [{ field: 'Notes', before: null, after: input.notes }] : []),
    ],
    createdAt: now,
  });
  return transactionRecord(document, accountNames, categoryNames, new Map());
}

function refundFingerprint(originalTransactionId: string, input: CreateRefundInput): string {
  return createHash('sha256')
    .update(
      JSON.stringify({
        originalTransactionId,
        accountId: input.accountId,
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
  if (!ObjectId.isValid(input.accountId)) {
    throw new InputValidationError('Choose an active account for the refund.');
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
        { _id: originalId, ownerId, type: 'expense' },
        { session },
      );
      if (!original) throw new InputValidationError('Only an existing expense can be refunded.');
      rejectFutureLedgerDate(input.transactionDate, 'Refund date');
      if (input.transactionDate < original.transactionDate) {
        throw new InputValidationError(
          'Refund date must be on or after the original expense date.',
        );
      }
      const refundAccount = await accountCollection(db).findOne(
        {
          _id: new ObjectId(input.accountId),
          ownerId,
          archived: false,
          ...notRecycledAccountFilter,
        },
        { session },
      );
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
        refundOfTransactionId: original._id,
        refundedMinorUnits: 0,
        recurringScheduleId: null,
        recurringDueDate: null,
        loanId: null,
        principalMinorUnits: 0,
        interestMinorUnits: 0,
        amountMinorUnits,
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

export async function setRecurringScheduleStatus(
  ownerId: string,
  id: string,
  status: RecurringStatus,
): Promise<boolean> {
  if (!ObjectId.isValid(id)) return false;
  const db = await database();
  const result = await db
    .collection<RecurringScheduleDocument>('recurring_schedules')
    .updateOne({ _id: new ObjectId(id), ownerId }, { $set: { status, updatedAt: new Date() } });
  return result.matchedCount === 1;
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
): Promise<{ transactions: TransactionRecord[]; total: number; page: number; pageSize: number }> {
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
  const page = Math.max(1, Math.floor(filters.page ?? 1));
  const pageSize = Math.min(100, Math.max(1, Math.floor(filters.pageSize ?? 25)));
  const collection = transactionCollection(db);
  const [documents, total] = await Promise.all([
    collection
      .find(query)
      .sort({ transactionDate: -1, _id: -1 })
      .skip((page - 1) * pageSize)
      .limit(pageSize)
      .toArray(),
    collection.countDocuments(query),
  ]);
  return {
    transactions: await populateTransactionRecords(db, ownerId, documents),
    total,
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
  const loanIds = new Map<string, ObjectId>();
  for (const document of documents) {
    accountIds.set(document.accountId.toHexString(), document.accountId);
    if (document.destinationAccountId) {
      accountIds.set(document.destinationAccountId.toHexString(), document.destinationAccountId);
    }
    if (document.categoryId)
      categoryIds.set(document.categoryId.toHexString(), document.categoryId);
    if (document.loanId) loanIds.set(document.loanId.toHexString(), document.loanId);
  }
  const txIds = documents.map((document) => document._id);
  const [accounts, categories, loans, receiptAgg] = await Promise.all([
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
  const loanNames = new Map(loans.map((loan) => [loan._id.toHexString(), loan.name]));
  const receiptCounts = new Map(receiptAgg.map(({ _id, count }) => [_id.toHexString(), count]));
  return documents.map((document) =>
    transactionRecord(document, accountNames, categoryNames, loanNames, receiptCounts),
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
  if (patch.transactionDate !== undefined) {
    const nextDate = dateOnly(patch.transactionDate);
    const prevDate = dateOnly(current.transactionDate);
    if (nextDate !== prevDate) {
      rejectFutureLedgerDate(patch.transactionDate, 'Transaction date');
      if (current.type === 'expense') {
        const earliestRefund = await transactionCollection(db).findOne(
          { ownerId, refundOfTransactionId: transactionId },
          { sort: { transactionDate: 1 }, projection: { transactionDate: 1 } },
        );
        if (earliestRefund && patch.transactionDate > earliestRefund.transactionDate) {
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
        if (original && patch.transactionDate < original.transactionDate) {
          throw new InputValidationError(
            'Refund date must be on or after the original expense date.',
          );
        }
      }
      set.transactionDate = patch.transactionDate;
      changes.push({ field: 'Date', before: prevDate, after: nextDate });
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
    categoryCollection(db).countDocuments({ ownerId, archived: false }),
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
