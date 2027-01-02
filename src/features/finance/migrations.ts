import 'server-only';

import { ObjectId, type Db, type Document } from 'mongodb';
import { logger } from '@/lib/logger';
import { defaultCategories } from './types';
import { normalizeName } from './validation';

type CollectionSpec = { name: string; validator: Document };

function transactionValidator(
  includeIdempotencyKey: boolean,
  includeRefundFields = false,
  includeRecurringFields = false,
  includeLoanPaymentFields = false,
  notesMaxLength = 500,
  includeUpdatedAt = false,
  includeMerchantAndIncomeFields = false,
  includeSplitsAndVoidFields = false,
  includeFlagAndTags = false,
  includeCardPayment = false,
  includePaymentMethod = false,
): Document {
  const required = [
    'ownerId',
    'type',
    'accountId',
    'destinationAccountId',
    'categoryId',
    'amountMinorUnits',
    'currency',
    'description',
    'notes',
    'transactionDate',
    'createdAt',
    'schemaVersion',
    ...(includeIdempotencyKey ? ['idempotencyKey', 'idempotencyFingerprint'] : []),
    ...(includeRefundFields ? ['refundOfTransactionId', 'refundedMinorUnits'] : []),
    ...(includeRecurringFields ? ['recurringScheduleId', 'recurringDueDate'] : []),
    ...(includeLoanPaymentFields ? ['loanId', 'principalMinorUnits', 'interestMinorUnits'] : []),
  ];
  return {
    $jsonSchema: {
      bsonType: 'object',
      required,
      properties: {
        ownerId: { bsonType: 'string', minLength: 1 },
        type: {
          enum: [
            'income',
            'expense',
            'transfer',
            ...(includeRefundFields ? ['refund'] : []),
            ...(includeLoanPaymentFields ? ['loan-payment'] : []),
            ...(includeCardPayment ? ['card-payment'] : []),
          ],
        },
        ...(includeIdempotencyKey
          ? {
              idempotencyKey: { bsonType: 'string', minLength: 36, maxLength: 36 },
              idempotencyFingerprint: { bsonType: 'string', minLength: 64, maxLength: 64 },
            }
          : {}),
        ...(includeRefundFields
          ? {
              refundOfTransactionId: { bsonType: ['objectId', 'null'] },
              refundedMinorUnits: { bsonType: ['int', 'long', 'double'], minimum: 0 },
            }
          : {}),
        ...(includeRecurringFields
          ? {
              recurringScheduleId: { bsonType: ['objectId', 'null'] },
              recurringDueDate: { bsonType: ['date', 'null'] },
            }
          : {}),
        ...(includeLoanPaymentFields
          ? {
              loanId: { bsonType: ['objectId', 'null'] },
              principalMinorUnits: { bsonType: ['int', 'long', 'double'], minimum: 0 },
              interestMinorUnits: { bsonType: ['int', 'long', 'double'], minimum: 0 },
            }
          : {}),
        accountId: { bsonType: 'objectId' },
        destinationAccountId: { bsonType: ['objectId', 'null'] },
        categoryId: { bsonType: ['objectId', 'null'] },
        amountMinorUnits: { bsonType: ['int', 'long', 'double'], minimum: 1 },
        currency: { bsonType: 'string', pattern: '^[A-Z]{3}$' },
        description: { bsonType: 'string', minLength: 1, maxLength: 120 },
        notes: { bsonType: 'string', maxLength: notesMaxLength },
        transactionDate: { bsonType: 'date' },
        createdAt: { bsonType: 'date' },
        ...(includeUpdatedAt ? { updatedAt: { bsonType: ['date', 'null'] } } : {}),
        ...(includeMerchantAndIncomeFields
          ? {
              merchantId: { bsonType: ['objectId', 'null'] },
              grossAmountMinorUnits: { bsonType: ['int', 'long', 'double', 'null'], minimum: 1 },
              incomeDeductions: {
                bsonType: ['array', 'null'],
                maxItems: 50,
                items: {
                  bsonType: 'object',
                  required: ['label', 'normalizedLabel', 'kind', 'payer', 'amountMinorUnits'],
                  properties: {
                    label: { bsonType: 'string', minLength: 1, maxLength: 80 },
                    normalizedLabel: { bsonType: 'string', minLength: 1, maxLength: 80 },
                    kind: { enum: ['tax', 'benefit', 'other'] },
                    payer: { enum: ['employee', 'employer'] },
                    amountMinorUnits: { bsonType: ['int', 'long', 'double'], minimum: 1 },
                  },
                },
              },
            }
          : {}),
        ...(includeSplitsAndVoidFields
          ? {
              voidedAt: { bsonType: ['date', 'null'] },
              voidReason: { bsonType: ['string', 'null'], maxLength: 240 },
              splits: {
                bsonType: ['array', 'null'],
                maxItems: 20,
                items: {
                  bsonType: 'object',
                  required: ['categoryId', 'amountMinorUnits'],
                  properties: {
                    categoryId: { bsonType: 'objectId' },
                    amountMinorUnits: { bsonType: ['int', 'long', 'double'], minimum: 1 },
                    note: { bsonType: ['string', 'null'], maxLength: 120 },
                  },
                },
              },
            }
          : {}),
        ...(includeFlagAndTags
          ? {
              flag: {
                enum: [
                  'flagged',
                  'needs-review',
                  'reconciled',
                  'tax-deductible',
                  'reimbursable',
                  'disputed',
                  null,
                ],
              },
              tags: {
                bsonType: ['array', 'null'],
                maxItems: 10,
                items: { bsonType: 'string', minLength: 1, maxLength: 32 },
              },
            }
          : {}),
        ...(includePaymentMethod
          ? {
              paymentMethod: {
                enum: [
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
                  null,
                ],
              },
            }
          : {}),
        schemaVersion: { bsonType: ['int', 'long', 'double'], enum: [1] },
      },
    },
  };
}

const collections: CollectionSpec[] = [
  {
    name: 'accounts',
    validator: {
      $jsonSchema: {
        bsonType: 'object',
        required: [
          'ownerId',
          'name',
          'normalizedName',
          'type',
          'currency',
          'openingBalanceMinorUnits',
          'archived',
          'createdAt',
          'updatedAt',
          'schemaVersion',
        ],
        properties: {
          ownerId: { bsonType: 'string', minLength: 1 },
          name: { bsonType: 'string', minLength: 1, maxLength: 80 },
          normalizedName: { bsonType: 'string', minLength: 1, maxLength: 80 },
          institution: { bsonType: 'string', maxLength: 80 },
          type: { enum: ['checking', 'savings', 'cash', 'credit-card', 'investment', 'other'] },
          currency: { bsonType: 'string', pattern: '^[A-Z]{3}$' },
          openingBalanceMinorUnits: { bsonType: ['int', 'long', 'double'] },
          archived: { bsonType: 'bool' },
          createdAt: { bsonType: 'date' },
          updatedAt: { bsonType: 'date' },
          schemaVersion: { bsonType: ['int', 'long', 'double'], enum: [1] },
        },
      },
    },
  },
  {
    name: 'categories',
    validator: {
      $jsonSchema: {
        bsonType: 'object',
        required: [
          'ownerId',
          'name',
          'normalizedName',
          'type',
          'icon',
          'color',
          'isDefault',
          'archived',
          'createdAt',
          'updatedAt',
          'schemaVersion',
        ],
        properties: {
          ownerId: { bsonType: 'string', minLength: 1 },
          name: { bsonType: 'string', minLength: 1, maxLength: 48 },
          normalizedName: { bsonType: 'string', minLength: 1, maxLength: 48 },
          type: { enum: ['income', 'expense'] },
          icon: { bsonType: 'string', maxLength: 24 },
          color: { bsonType: 'string', maxLength: 16 },
          isDefault: { bsonType: 'bool' },
          archived: { bsonType: 'bool' },
          createdAt: { bsonType: 'date' },
          updatedAt: { bsonType: 'date' },
          schemaVersion: { bsonType: ['int', 'long', 'double'], enum: [1] },
        },
      },
    },
  },
];

async function ensureCollection(db: Db, spec: CollectionSpec): Promise<void> {
  const existing = new Set(
    await db
      .listCollections({}, { nameOnly: true })
      .map((row) => row.name)
      .toArray(),
  );
  if (!existing.has(spec.name)) {
    try {
      await db.createCollection(spec.name, {
        validator: spec.validator,
        validationLevel: 'strict',
      });
    } catch (error) {
      if ((error as { code?: number }).code !== 48) throw error;
    }
  } else {
    await db.command({
      collMod: spec.name,
      validator: spec.validator,
      validationLevel: 'moderate',
      validationAction: 'error',
    });
  }
}

async function applyMigration(
  db: Db,
  migrationId: string,
  schemaVersion: number,
  apply: () => Promise<void>,
): Promise<void> {
  const ledger = db.collection<{ _id: string; appliedAt: Date; schemaVersion: number }>(
    'schema_migrations',
  );
  if (await ledger.findOne({ _id: migrationId })) return;
  await apply();
  try {
    await ledger.insertOne({ _id: migrationId, appliedAt: new Date(), schemaVersion });
    logger.info({ migration: migrationId, schemaVersion }, 'Applied finance schema migration');
  } catch (error) {
    if ((error as { code?: number }).code !== 11000) throw error;
  }
}

async function applyMigrations(db: Db): Promise<void> {
  await applyMigration(db, '0001-accounts-and-categories', 1, async () => {
    for (const spec of collections) await ensureCollection(db, spec);
    await db
      .collection('accounts')
      .createIndex(
        { ownerId: 1, normalizedName: 1 },
        { unique: true, name: 'accounts_owner_name_unique' },
      );
    await db
      .collection('accounts')
      .createIndex(
        { ownerId: 1, archived: 1, updatedAt: -1 },
        { name: 'accounts_owner_active_updated' },
      );
    await db
      .collection('categories')
      .createIndex(
        { ownerId: 1, type: 1, normalizedName: 1 },
        { unique: true, name: 'categories_owner_type_name_unique' },
      );
    await db
      .collection('categories')
      .createIndex(
        { ownerId: 1, archived: 1, type: 1, name: 1 },
        { name: 'categories_owner_active_type_name' },
      );
  });

  await applyMigration(db, '0002-transaction-ledger', 2, async () => {
    await ensureCollection(db, {
      name: 'transactions',
      validator: {
        $jsonSchema: {
          bsonType: 'object',
          required: [
            'ownerId',
            'type',
            'accountId',
            'destinationAccountId',
            'categoryId',
            'amountMinorUnits',
            'currency',
            'description',
            'notes',
            'transactionDate',
            'createdAt',
            'schemaVersion',
          ],
          properties: {
            ownerId: { bsonType: 'string', minLength: 1 },
            type: { enum: ['income', 'expense', 'transfer'] },
            accountId: { bsonType: 'objectId' },
            destinationAccountId: { bsonType: ['objectId', 'null'] },
            categoryId: { bsonType: ['objectId', 'null'] },
            amountMinorUnits: { bsonType: ['int', 'long', 'double'], minimum: 1 },
            currency: { bsonType: 'string', pattern: '^[A-Z]{3}$' },
            description: { bsonType: 'string', minLength: 1, maxLength: 120 },
            notes: { bsonType: 'string', maxLength: 500 },
            transactionDate: { bsonType: 'date' },
            createdAt: { bsonType: 'date' },
            schemaVersion: { bsonType: ['int', 'long', 'double'], enum: [1] },
          },
        },
      },
    });
    await db
      .collection('transactions')
      .createIndex(
        { ownerId: 1, transactionDate: -1, _id: -1 },
        { name: 'transactions_owner_date' },
      );
    await db
      .collection('transactions')
      .createIndex(
        { ownerId: 1, accountId: 1, transactionDate: -1 },
        { name: 'transactions_owner_account_date' },
      );
    await db
      .collection('transactions')
      .createIndex(
        { ownerId: 1, destinationAccountId: 1, transactionDate: -1 },
        { name: 'transactions_owner_destination_date' },
      );
  });

  await applyMigration(db, '0003-transaction-idempotency', 3, async () => {
    const transactionDocuments = db.collection<{
      _id: import('mongodb').ObjectId;
      ownerId: string;
    }>('transactions');
    const legacyDocuments = await transactionDocuments
      .find({ idempotencyKey: { $exists: false } }, { projection: { _id: 1, ownerId: 1 } })
      .toArray();
    if (legacyDocuments.length) {
      await transactionDocuments.bulkWrite(
        legacyDocuments.map((document) => ({
          updateOne: {
            filter: { _id: document._id, idempotencyKey: { $exists: false } },
            update: {
              $set: {
                idempotencyKey: `legacy-${document._id.toHexString()}-0000`,
                idempotencyFingerprint: '0'.repeat(64),
              },
            },
          },
        })),
        { ordered: false },
      );
    }
    await db.command({
      collMod: 'transactions',
      validator: transactionValidator(true),
      validationLevel: 'moderate',
      validationAction: 'error',
    });
    await db
      .collection('transactions')
      .createIndex(
        { ownerId: 1, idempotencyKey: 1 },
        { unique: true, name: 'transactions_owner_idempotency_unique' },
      );
  });

  await applyMigration(db, '0004-linked-refunds', 4, async () => {
    const transactionDocuments = db.collection<{ _id: import('mongodb').ObjectId }>('transactions');
    const legacyDocuments = await transactionDocuments
      .find(
        {
          $or: [
            { refundOfTransactionId: { $exists: false } },
            { refundedMinorUnits: { $exists: false } },
          ],
        },
        { projection: { _id: 1 } },
      )
      .toArray();
    if (legacyDocuments.length) {
      await transactionDocuments.bulkWrite(
        legacyDocuments.map((document) => ({
          updateOne: {
            filter: { _id: document._id },
            update: {
              $set: { refundOfTransactionId: null, refundedMinorUnits: 0 },
            },
          },
        })),
        { ordered: false },
      );
    }
    await db.command({
      collMod: 'transactions',
      validator: transactionValidator(true, true),
      validationLevel: 'moderate',
      validationAction: 'error',
    });
    await db
      .collection('transactions')
      .createIndex(
        { ownerId: 1, refundOfTransactionId: 1, transactionDate: -1 },
        { name: 'transactions_owner_refund_parent_date' },
      );
  });

  await applyMigration(db, '0005-recurring-schedules', 5, async () => {
    const transactions = db.collection<{ _id: import('mongodb').ObjectId }>('transactions');
    const legacyTransactions = await transactions
      .find(
        {
          $or: [
            { recurringScheduleId: { $exists: false } },
            { recurringDueDate: { $exists: false } },
          ],
        },
        { projection: { _id: 1 } },
      )
      .toArray();
    if (legacyTransactions.length) {
      await transactions.bulkWrite(
        legacyTransactions.map(({ _id }) => ({
          updateOne: {
            filter: { _id },
            update: { $set: { recurringScheduleId: null, recurringDueDate: null } },
          },
        })),
        { ordered: false },
      );
    }
    await db.command({
      collMod: 'transactions',
      validator: transactionValidator(true, true, true),
      validationLevel: 'moderate',
      validationAction: 'error',
    });
    const recurringSchema = {
      validator: {
        $jsonSchema: {
          bsonType: 'object',
          required: [
            'ownerId',
            'name',
            'type',
            'accountId',
            'categoryId',
            'amountMinorUnits',
            'currency',
            'cadence',
            'startDate',
            'nextDueDate',
            'lastPaidDate',
            'anchorDay',
            'anchorMonth',
            'status',
            'idempotencyKey',
            'idempotencyFingerprint',
            'createdAt',
            'updatedAt',
            'schemaVersion',
          ],
          properties: {
            ownerId: { bsonType: 'string', minLength: 1 },
            name: { bsonType: 'string', minLength: 1, maxLength: 80 },
            type: { enum: ['income', 'expense'] },
            accountId: { bsonType: 'objectId' },
            categoryId: { bsonType: 'objectId' },
            amountMinorUnits: { bsonType: ['int', 'long', 'double'], minimum: 1 },
            currency: { bsonType: 'string', pattern: '^[A-Z]{3}$' },
            cadence: { enum: ['weekly', 'biweekly', 'monthly', 'quarterly', 'yearly'] },
            startDate: { bsonType: 'date' },
            nextDueDate: { bsonType: 'date' },
            lastPaidDate: { bsonType: ['date', 'null'] },
            anchorDay: { bsonType: ['int', 'long', 'double'], minimum: 1, maximum: 31 },
            anchorMonth: { bsonType: ['int', 'long', 'double'], minimum: 0, maximum: 11 },
            status: { enum: ['active', 'paused'] },
            idempotencyKey: { bsonType: 'string', minLength: 36, maxLength: 36 },
            idempotencyFingerprint: { bsonType: 'string', minLength: 64, maxLength: 64 },
            createdAt: { bsonType: 'date' },
            updatedAt: { bsonType: 'date' },
            schemaVersion: { bsonType: ['int', 'long', 'double'], enum: [1] },
          },
        },
      },
      validationLevel: 'strict',
      validationAction: 'error',
    };
    try {
      await db.createCollection('recurring_schedules', recurringSchema);
    } catch (error) {
      if ((error as { code?: number }).code !== 48) throw error;
      await db.command({ collMod: 'recurring_schedules', ...recurringSchema });
    }
    await db
      .collection('recurring_schedules')
      .createIndex(
        { ownerId: 1, status: 1, nextDueDate: 1 },
        { name: 'recurring_owner_status_due' },
      );
    await db
      .collection('recurring_schedules')
      .createIndex(
        { ownerId: 1, idempotencyKey: 1 },
        { unique: true, name: 'recurring_owner_idempotency_unique' },
      );
    await db
      .collection('transactions')
      .createIndex(
        { ownerId: 1, recurringScheduleId: 1, transactionDate: -1 },
        { name: 'transactions_owner_recurring_date' },
      );
    await db.collection('transactions').createIndex(
      { ownerId: 1, recurringScheduleId: 1, recurringDueDate: 1 },
      {
        name: 'transactions_recurring_occurrence_unique',
        unique: true,
        partialFilterExpression: { recurringScheduleId: { $type: 'objectId' } },
      },
    );
  });

  await applyMigration(db, '0006-recurring-schedule-idempotency', 6, async () => {
    const schedules = db.collection<{
      _id: import('mongodb').ObjectId;
      ownerId: string;
    }>('recurring_schedules');
    const legacySchedules = await schedules
      .find(
        {
          $or: [
            { idempotencyKey: { $exists: false } },
            { idempotencyFingerprint: { $exists: false } },
          ],
        },
        { projection: { _id: 1, ownerId: 1 } },
      )
      .toArray();
    if (legacySchedules.length) {
      await schedules.bulkWrite(
        legacySchedules.map(({ _id }) => ({
          updateOne: {
            filter: { _id },
            update: {
              $set: {
                idempotencyKey: `legacy-${_id.toHexString()}-0000`,
                idempotencyFingerprint: '0'.repeat(64),
              },
            },
          },
        })),
        { ordered: false },
      );
    }
    await db.command({
      collMod: 'recurring_schedules',
      validator: {
        $jsonSchema: {
          bsonType: 'object',
          required: [
            'ownerId',
            'name',
            'type',
            'accountId',
            'categoryId',
            'amountMinorUnits',
            'currency',
            'cadence',
            'startDate',
            'nextDueDate',
            'lastPaidDate',
            'anchorDay',
            'anchorMonth',
            'status',
            'idempotencyKey',
            'idempotencyFingerprint',
            'createdAt',
            'updatedAt',
            'schemaVersion',
          ],
          properties: {
            ownerId: { bsonType: 'string', minLength: 1 },
            name: { bsonType: 'string', minLength: 1, maxLength: 80 },
            type: { enum: ['income', 'expense'] },
            accountId: { bsonType: 'objectId' },
            categoryId: { bsonType: 'objectId' },
            amountMinorUnits: { bsonType: ['int', 'long', 'double'], minimum: 1 },
            currency: { bsonType: 'string', pattern: '^[A-Z]{3}$' },
            cadence: { enum: ['weekly', 'biweekly', 'monthly', 'quarterly', 'yearly'] },
            startDate: { bsonType: 'date' },
            nextDueDate: { bsonType: 'date' },
            lastPaidDate: { bsonType: ['date', 'null'] },
            anchorDay: { bsonType: ['int', 'long', 'double'], minimum: 1, maximum: 31 },
            anchorMonth: { bsonType: ['int', 'long', 'double'], minimum: 0, maximum: 11 },
            status: { enum: ['active', 'paused'] },
            idempotencyKey: { bsonType: 'string', minLength: 36, maxLength: 36 },
            idempotencyFingerprint: { bsonType: 'string', minLength: 64, maxLength: 64 },
            createdAt: { bsonType: 'date' },
            updatedAt: { bsonType: 'date' },
            schemaVersion: { bsonType: ['int', 'long', 'double'], enum: [1] },
          },
        },
      },
      validationLevel: 'strict',
      validationAction: 'error',
    });
    await schedules.createIndex(
      { ownerId: 1, idempotencyKey: 1 },
      { unique: true, name: 'recurring_owner_idempotency_unique' },
    );
  });

  await applyMigration(db, '0007-loans-and-payment-ledger', 7, async () => {
    const transactions = db.collection('transactions');
    await transactions.updateMany(
      {
        $or: [
          { loanId: { $exists: false } },
          { principalMinorUnits: { $exists: false } },
          { interestMinorUnits: { $exists: false } },
        ],
      },
      { $set: { loanId: null, principalMinorUnits: 0, interestMinorUnits: 0 } },
    );
    await db.command({
      collMod: 'transactions',
      validator: transactionValidator(true, true, true, true),
      validationLevel: 'strict',
      validationAction: 'error',
    });
    await transactions.createIndex(
      { ownerId: 1, loanId: 1, transactionDate: -1, _id: -1 },
      { name: 'transactions_owner_loan_date' },
    );

    const loanSchema = {
      validator: {
        $jsonSchema: {
          bsonType: 'object',
          required: [
            'ownerId',
            'name',
            'lender',
            'type',
            'currency',
            'originalPrincipalMinorUnits',
            'outstandingPrincipalMinorUnits',
            'annualRateBasisPoints',
            'termMonths',
            'paymentDayOfMonth',
            'interestMethod',
            'originationDate',
            'nextPaymentDate',
            'status',
            'idempotencyKey',
            'idempotencyFingerprint',
            'createdAt',
            'updatedAt',
            'schemaVersion',
          ],
          properties: {
            ownerId: { bsonType: 'string', minLength: 1 },
            name: { bsonType: 'string', minLength: 1, maxLength: 80 },
            lender: { bsonType: 'string', minLength: 1, maxLength: 80 },
            type: { enum: ['mortgage', 'auto', 'student', 'personal', 'credit-line', 'other'] },
            currency: { bsonType: 'string', pattern: '^[A-Z]{3}$' },
            originalPrincipalMinorUnits: {
              bsonType: ['int', 'long', 'double'],
              minimum: 1,
            },
            outstandingPrincipalMinorUnits: {
              bsonType: ['int', 'long', 'double'],
              minimum: 0,
            },
            annualRateBasisPoints: {
              bsonType: ['int', 'long', 'double', 'null'],
              minimum: 0,
              maximum: 100_000,
            },
            termMonths: { bsonType: ['int', 'long', 'double', 'null'], minimum: 1, maximum: 600 },
            paymentDayOfMonth: { bsonType: ['int', 'long', 'double'], minimum: 1, maximum: 31 },
            interestMethod: { enum: ['fixed-apr', 'manual'] },
            originationDate: { bsonType: 'date' },
            nextPaymentDate: { bsonType: 'date' },
            status: { enum: ['active', 'paid-off'] },
            idempotencyKey: { bsonType: 'string', minLength: 36, maxLength: 36 },
            idempotencyFingerprint: { bsonType: 'string', minLength: 64, maxLength: 64 },
            createdAt: { bsonType: 'date' },
            updatedAt: { bsonType: 'date' },
            schemaVersion: { bsonType: ['int', 'long', 'double'], enum: [1] },
          },
        },
      },
      validationLevel: 'strict',
      validationAction: 'error',
    };
    try {
      await db.createCollection('loans', loanSchema);
    } catch (error) {
      if ((error as { code?: number }).code !== 48) throw error;
      await db.command({ collMod: 'loans', ...loanSchema });
    }
    await db
      .collection('loans')
      .createIndex(
        { ownerId: 1, status: 1, updatedAt: -1 },
        { name: 'loans_owner_status_updated' },
      );
    await db
      .collection('loans')
      .createIndex(
        { ownerId: 1, idempotencyKey: 1 },
        { unique: true, name: 'loans_owner_idempotency_unique' },
      );
  });

  await applyMigration(db, '0008-default-category-identifiers', 8, async () => {
    const categories = db.collection<{
      _id: import('mongodb').ObjectId;
      ownerId: string;
      type: 'income' | 'expense';
      normalizedName: string;
      isDefault: boolean;
      defaultKey?: string;
    }>('categories');
    const owners = await categories.distinct('ownerId', { isDefault: true });
    const defaults = defaultCategories.map((category) => ({
      ...category,
      defaultKey: `${category.type}:${normalizeName(category.name)}`,
      normalizedName: normalizeName(category.name),
    }));

    for (const ownerId of owners) {
      if (typeof ownerId !== 'string') continue;
      const ownerCategories = await categories
        .find({ ownerId, isDefault: true })
        .sort({ createdAt: 1, _id: 1 })
        .toArray();
      const assignedKeys = new Set(
        ownerCategories.flatMap((category) => (category.defaultKey ? [category.defaultKey] : [])),
      );
      const unassigned = ownerCategories.filter((category) => !category.defaultKey);
      const assignments = new Map<string, string>();

      for (const category of unassigned) {
        const matchingDefault = defaults.find(
          (candidate) =>
            candidate.type === category.type &&
            candidate.normalizedName === category.normalizedName &&
            !assignedKeys.has(candidate.defaultKey),
        );
        if (!matchingDefault) continue;
        assignments.set(category._id.toHexString(), matchingDefault.defaultKey);
        assignedKeys.add(matchingDefault.defaultKey);
      }

      const remainingDefaults = defaults.filter((item) => !assignedKeys.has(item.defaultKey));
      const remainingCategories = unassigned.filter(
        (category) => !assignments.has(category._id.toHexString()),
      );
      for (const category of remainingCategories) {
        const matchingDefault =
          remainingDefaults.find((item) => item.type === category.type) ?? remainingDefaults[0];
        if (!matchingDefault) break;
        assignments.set(category._id.toHexString(), matchingDefault.defaultKey);
        assignedKeys.add(matchingDefault.defaultKey);
        remainingDefaults.splice(remainingDefaults.indexOf(matchingDefault), 1);
      }

      if (assignments.size) {
        await categories.bulkWrite(
          [...assignments].map(([id, defaultKey]) => ({
            updateOne: {
              filter: { _id: new ObjectId(id), ownerId, defaultKey: { $exists: false } },
              update: { $set: { defaultKey } },
            },
          })),
        );
      }
    }

    await categories.createIndex(
      { ownerId: 1, defaultKey: 1 },
      {
        unique: true,
        name: 'categories_owner_default_key_unique',
        partialFilterExpression: { defaultKey: { $type: 'string' } },
      },
    );
  });

  await applyMigration(db, '0009-identity-session-revocations', 9, async () => {
    const collectionSpec: CollectionSpec = {
      name: 'identity_session_revocations',
      validator: {
        $jsonSchema: {
          bsonType: 'object',
          required: ['subject', 'revokedAt', 'schemaVersion'],
          properties: {
            subject: { bsonType: 'string', minLength: 1, maxLength: 256 },
            revokedAt: { bsonType: 'date' },
            schemaVersion: { bsonType: ['int', 'long', 'double'], enum: [1] },
          },
        },
      },
    };
    await ensureCollection(db, collectionSpec);
    await db
      .collection('identity_session_revocations')
      .createIndex({ subject: 1 }, { unique: true, name: 'identity_revocation_subject_unique' });
  });

  await applyMigration(db, '0010-recycle-bin-receipts-audit-and-markdown-notes', 10, async () => {
    await ensureCollection(db, {
      name: 'accounts',
      validator: {
        $jsonSchema: {
          bsonType: 'object',
          required: [
            'ownerId',
            'name',
            'normalizedName',
            'type',
            'currency',
            'openingBalanceMinorUnits',
            'archived',
            'createdAt',
            'updatedAt',
            'schemaVersion',
          ],
          properties: {
            ownerId: { bsonType: 'string', minLength: 1 },
            name: { bsonType: 'string', minLength: 1, maxLength: 80 },
            normalizedName: { bsonType: 'string', minLength: 1, maxLength: 80 },
            institution: { bsonType: 'string', maxLength: 80 },
            type: { enum: ['checking', 'savings', 'cash', 'credit-card', 'investment', 'other'] },
            currency: { bsonType: 'string', pattern: '^[A-Z]{3}$' },
            openingBalanceMinorUnits: { bsonType: ['int', 'long', 'double'] },
            archived: { bsonType: 'bool' },
            recycledAt: { bsonType: ['date', 'null'] },
            createdAt: { bsonType: 'date' },
            updatedAt: { bsonType: 'date' },
            schemaVersion: { bsonType: ['int', 'long', 'double'], enum: [1] },
          },
        },
      },
    });
    await db
      .collection('accounts')
      .createIndex(
        { ownerId: 1, recycledAt: 1, updatedAt: -1 },
        { name: 'accounts_owner_recycled_updated' },
      );

    await ensureCollection(db, {
      name: 'transactions',
      validator: transactionValidator(true, true, true, true, 4000, true),
    });

    await ensureCollection(db, {
      name: 'transaction_receipts',
      validator: {
        $jsonSchema: {
          bsonType: 'object',
          required: [
            'ownerId',
            'transactionId',
            'storageKey',
            'fileName',
            'contentType',
            'sizeBytes',
            'uploadedBy',
            'createdAt',
            'schemaVersion',
          ],
          properties: {
            ownerId: { bsonType: 'string', minLength: 1 },
            transactionId: { bsonType: 'objectId' },
            storageKey: { bsonType: 'string', minLength: 1, maxLength: 512 },
            fileName: { bsonType: 'string', minLength: 1, maxLength: 120 },
            contentType: {
              enum: ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'],
            },
            sizeBytes: { bsonType: ['int', 'long', 'double'], minimum: 1, maximum: 5_242_880 },
            uploadedBy: { bsonType: 'string', minLength: 1, maxLength: 120 },
            createdAt: { bsonType: 'date' },
            schemaVersion: { bsonType: ['int', 'long', 'double'], enum: [1] },
          },
        },
      },
    });
    await db
      .collection('transaction_receipts')
      .createIndex(
        { ownerId: 1, transactionId: 1, createdAt: -1 },
        { name: 'receipts_owner_transaction_created' },
      );

    await ensureCollection(db, {
      name: 'transaction_audit_logs',
      validator: {
        $jsonSchema: {
          bsonType: 'object',
          required: [
            'ownerId',
            'transactionId',
            'action',
            'actorId',
            'actorName',
            'summary',
            'changes',
            'createdAt',
            'schemaVersion',
          ],
          properties: {
            ownerId: { bsonType: 'string', minLength: 1 },
            transactionId: { bsonType: 'objectId' },
            action: {
              enum: ['created', 'updated', 'refund_recorded', 'receipt_added', 'receipt_removed'],
            },
            actorId: { bsonType: 'string', minLength: 1, maxLength: 256 },
            actorName: { bsonType: 'string', minLength: 1, maxLength: 120 },
            summary: { bsonType: 'string', minLength: 1, maxLength: 240 },
            changes: {
              bsonType: 'array',
              items: {
                bsonType: 'object',
                required: ['field', 'before', 'after'],
                properties: {
                  field: { bsonType: 'string', minLength: 1, maxLength: 60 },
                  before: { bsonType: ['string', 'null'], maxLength: 4000 },
                  after: { bsonType: ['string', 'null'], maxLength: 4000 },
                },
              },
            },
            createdAt: { bsonType: 'date' },
            schemaVersion: { bsonType: ['int', 'long', 'double'], enum: [1] },
          },
        },
      },
    });
    await db
      .collection('transaction_audit_logs')
      .createIndex(
        { ownerId: 1, transactionId: 1, createdAt: -1 },
        { name: 'audit_logs_owner_transaction_created' },
      );
  });

  await applyMigration(
    db,
    '0011-gift-cards-merchants-income-breakdowns-and-recycle-bin',
    11,
    async () => {
      await ensureCollection(db, {
        name: 'accounts',
        validator: {
          $jsonSchema: {
            bsonType: 'object',
            required: [
              'ownerId',
              'name',
              'normalizedName',
              'type',
              'currency',
              'openingBalanceMinorUnits',
              'archived',
              'createdAt',
              'updatedAt',
              'schemaVersion',
            ],
            properties: {
              ownerId: { bsonType: 'string', minLength: 1 },
              name: { bsonType: 'string', minLength: 1, maxLength: 80 },
              normalizedName: { bsonType: 'string', minLength: 1, maxLength: 80 },
              institution: { bsonType: 'string', maxLength: 80 },
              type: {
                enum: [
                  'checking',
                  'savings',
                  'cash',
                  'credit-card',
                  'gift-card',
                  'investment',
                  'other',
                ],
              },
              currency: { bsonType: 'string', pattern: '^[A-Z]{3}$' },
              openingBalanceMinorUnits: { bsonType: ['int', 'long', 'double'] },
              archived: { bsonType: 'bool' },
              recycledAt: { bsonType: ['date', 'null'] },
              createdAt: { bsonType: 'date' },
              updatedAt: { bsonType: 'date' },
              schemaVersion: { bsonType: ['int', 'long', 'double'], enum: [1] },
            },
          },
        },
      });

      await ensureCollection(db, {
        name: 'categories',
        validator: {
          $jsonSchema: {
            bsonType: 'object',
            required: [
              'ownerId',
              'name',
              'normalizedName',
              'type',
              'icon',
              'color',
              'isDefault',
              'archived',
              'createdAt',
              'updatedAt',
              'schemaVersion',
            ],
            properties: {
              ownerId: { bsonType: 'string', minLength: 1 },
              name: { bsonType: 'string', minLength: 1, maxLength: 48 },
              normalizedName: { bsonType: 'string', minLength: 1, maxLength: 48 },
              type: { enum: ['income', 'expense'] },
              icon: { bsonType: 'string', maxLength: 24 },
              color: { bsonType: 'string', maxLength: 16 },
              isDefault: { bsonType: 'bool' },
              defaultKey: { bsonType: 'string' },
              archived: { bsonType: 'bool' },
              recycledAt: { bsonType: ['date', 'null'] },
              createdAt: { bsonType: 'date' },
              updatedAt: { bsonType: 'date' },
              schemaVersion: { bsonType: ['int', 'long', 'double'], enum: [1] },
            },
          },
        },
      });
      await db
        .collection('categories')
        .createIndex(
          { ownerId: 1, recycledAt: 1, type: 1, name: 1 },
          { name: 'categories_owner_recycled_type_name' },
        );

      await ensureCollection(db, {
        name: 'merchants',
        validator: {
          $jsonSchema: {
            bsonType: 'object',
            required: [
              'ownerId',
              'name',
              'normalizedName',
              'isDefault',
              'archived',
              'createdAt',
              'updatedAt',
              'schemaVersion',
            ],
            properties: {
              ownerId: { bsonType: 'string', minLength: 1 },
              name: { bsonType: 'string', minLength: 1, maxLength: 80 },
              normalizedName: { bsonType: 'string', minLength: 1, maxLength: 80 },
              isDefault: { bsonType: 'bool' },
              defaultKey: { bsonType: 'string' },
              archived: { bsonType: 'bool' },
              recycledAt: { bsonType: ['date', 'null'] },
              createdAt: { bsonType: 'date' },
              updatedAt: { bsonType: 'date' },
              schemaVersion: { bsonType: ['int', 'long', 'double'], enum: [1] },
            },
          },
        },
      });
      await db
        .collection('merchants')
        .createIndex(
          { ownerId: 1, normalizedName: 1 },
          { unique: true, name: 'merchants_owner_name_unique' },
        );
      await db
        .collection('merchants')
        .createIndex({ ownerId: 1, archived: 1, name: 1 }, { name: 'merchants_owner_active_name' });
      await db
        .collection('merchants')
        .createIndex(
          { ownerId: 1, recycledAt: 1, updatedAt: -1 },
          { name: 'merchants_owner_recycled_updated' },
        );
      await db.collection('merchants').createIndex(
        { ownerId: 1, defaultKey: 1 },
        {
          unique: true,
          name: 'merchants_owner_default_key_unique',
          partialFilterExpression: { defaultKey: { $type: 'string' } },
        },
      );

      await ensureCollection(db, {
        name: 'transactions',
        validator: transactionValidator(true, true, true, true, 4000, true, true),
      });
      await db
        .collection('transactions')
        .createIndex(
          { ownerId: 1, merchantId: 1, transactionDate: -1 },
          { name: 'transactions_owner_merchant_date' },
        );
    },
  );

  await applyMigration(
    db,
    '0012-budgets-paycheck-templates-splits-voids-and-card-details',
    12,
    async () => {
      await ensureCollection(db, {
        name: 'accounts',
        validator: {
          $jsonSchema: {
            bsonType: 'object',
            required: [
              'ownerId',
              'name',
              'normalizedName',
              'type',
              'currency',
              'openingBalanceMinorUnits',
              'archived',
              'createdAt',
              'updatedAt',
              'schemaVersion',
            ],
            properties: {
              ownerId: { bsonType: 'string', minLength: 1 },
              name: { bsonType: 'string', minLength: 1, maxLength: 80 },
              normalizedName: { bsonType: 'string', minLength: 1, maxLength: 80 },
              institution: { bsonType: 'string', maxLength: 80 },
              type: {
                enum: [
                  'checking',
                  'savings',
                  'cash',
                  'credit-card',
                  'gift-card',
                  'investment',
                  'other',
                ],
              },
              currency: { bsonType: 'string', pattern: '^[A-Z]{3}$' },
              openingBalanceMinorUnits: { bsonType: ['int', 'long', 'double'] },
              creditLimitMinorUnits: { bsonType: ['int', 'long', 'double', 'null'], minimum: 1 },
              statementClosingDay: {
                bsonType: ['int', 'long', 'double', 'null'],
                minimum: 1,
                maximum: 31,
              },
              paymentDueDay: {
                bsonType: ['int', 'long', 'double', 'null'],
                minimum: 1,
                maximum: 31,
              },
              archived: { bsonType: 'bool' },
              recycledAt: { bsonType: ['date', 'null'] },
              createdAt: { bsonType: 'date' },
              updatedAt: { bsonType: 'date' },
              schemaVersion: { bsonType: ['int', 'long', 'double'], enum: [1] },
            },
          },
        },
      });

      await ensureCollection(db, {
        name: 'transactions',
        validator: transactionValidator(true, true, true, true, 4000, true, true, true),
      });

      await ensureCollection(db, {
        name: 'transaction_audit_logs',
        validator: {
          $jsonSchema: {
            bsonType: 'object',
            required: [
              'ownerId',
              'transactionId',
              'action',
              'actorId',
              'actorName',
              'summary',
              'changes',
              'createdAt',
              'schemaVersion',
            ],
            properties: {
              ownerId: { bsonType: 'string', minLength: 1 },
              transactionId: { bsonType: 'objectId' },
              action: {
                enum: [
                  'created',
                  'updated',
                  'voided',
                  'refund_recorded',
                  'receipt_added',
                  'receipt_removed',
                ],
              },
              actorId: { bsonType: 'string', minLength: 1, maxLength: 256 },
              actorName: { bsonType: 'string', minLength: 1, maxLength: 120 },
              summary: { bsonType: 'string', minLength: 1, maxLength: 240 },
              changes: {
                bsonType: 'array',
                items: {
                  bsonType: 'object',
                  required: ['field', 'before', 'after'],
                  properties: {
                    field: { bsonType: 'string', minLength: 1, maxLength: 60 },
                    before: { bsonType: ['string', 'null'], maxLength: 4000 },
                    after: { bsonType: ['string', 'null'], maxLength: 4000 },
                  },
                },
              },
              createdAt: { bsonType: 'date' },
              schemaVersion: { bsonType: ['int', 'long', 'double'], enum: [1] },
            },
          },
        },
      });

      await ensureCollection(db, {
        name: 'budgets',
        validator: {
          $jsonSchema: {
            bsonType: 'object',
            required: [
              'ownerId',
              'categoryId',
              'currency',
              'monthlyLimitMinorUnits',
              'createdAt',
              'updatedAt',
              'schemaVersion',
            ],
            properties: {
              ownerId: { bsonType: 'string', minLength: 1 },
              categoryId: { bsonType: 'objectId' },
              currency: { bsonType: 'string', pattern: '^[A-Z]{3}$' },
              monthlyLimitMinorUnits: { bsonType: ['int', 'long', 'double'], minimum: 1 },
              createdAt: { bsonType: 'date' },
              updatedAt: { bsonType: 'date' },
              schemaVersion: { bsonType: ['int', 'long', 'double'], enum: [1] },
            },
          },
        },
      });
      await db
        .collection('budgets')
        .createIndex(
          { ownerId: 1, categoryId: 1, currency: 1 },
          { unique: true, name: 'budgets_owner_category_currency_unique' },
        );

      await ensureCollection(db, {
        name: 'paycheck_templates',
        validator: {
          $jsonSchema: {
            bsonType: 'object',
            required: [
              'ownerId',
              'name',
              'normalizedName',
              'accountId',
              'categoryId',
              'currency',
              'netAmountMinorUnits',
              'description',
              'createdAt',
              'updatedAt',
              'schemaVersion',
            ],
            properties: {
              ownerId: { bsonType: 'string', minLength: 1 },
              name: { bsonType: 'string', minLength: 1, maxLength: 80 },
              normalizedName: { bsonType: 'string', minLength: 1, maxLength: 80 },
              accountId: { bsonType: 'objectId' },
              categoryId: { bsonType: 'objectId' },
              currency: { bsonType: 'string', pattern: '^[A-Z]{3}$' },
              netAmountMinorUnits: { bsonType: ['int', 'long', 'double'], minimum: 1 },
              grossAmountMinorUnits: { bsonType: ['int', 'long', 'double', 'null'], minimum: 1 },
              incomeDeductions: {
                bsonType: ['array', 'null'],
                maxItems: 50,
                items: {
                  bsonType: 'object',
                  required: ['label', 'normalizedLabel', 'kind', 'payer', 'amountMinorUnits'],
                  properties: {
                    label: { bsonType: 'string', minLength: 1, maxLength: 80 },
                    normalizedLabel: { bsonType: 'string', minLength: 1, maxLength: 80 },
                    kind: { enum: ['tax', 'benefit', 'other'] },
                    payer: { enum: ['employee', 'employer'] },
                    amountMinorUnits: { bsonType: ['int', 'long', 'double'], minimum: 1 },
                  },
                },
              },
              description: { bsonType: 'string', minLength: 1, maxLength: 120 },
              createdAt: { bsonType: 'date' },
              updatedAt: { bsonType: 'date' },
              schemaVersion: { bsonType: ['int', 'long', 'double'], enum: [1] },
            },
          },
        },
      });
      await db
        .collection('paycheck_templates')
        .createIndex(
          { ownerId: 1, normalizedName: 1 },
          { unique: true, name: 'paycheck_templates_owner_name_unique' },
        );
    },
  );

  await applyMigration(db, '0013-account-timeline-reconciliations', 13, async () => {
    await ensureCollection(db, {
      name: 'account_month_reconciliations',
      validator: {
        $jsonSchema: {
          bsonType: 'object',
          required: [
            'ownerId',
            'accountId',
            'yearMonth',
            'status',
            'notes',
            'createdAt',
            'updatedAt',
            'schemaVersion',
          ],
          properties: {
            ownerId: { bsonType: 'string', minLength: 1 },
            accountId: { bsonType: 'objectId' },
            yearMonth: { bsonType: 'string', pattern: '^\\d{4}-\\d{2}$' },
            status: { enum: ['open', 'done'] },
            expectedOpeningMinorUnits: { bsonType: ['int', 'long', 'double', 'null'] },
            expectedClosingMinorUnits: { bsonType: ['int', 'long', 'double', 'null'] },
            anchorDateTime: { bsonType: ['string', 'null'], maxLength: 40 },
            notes: { bsonType: 'string', maxLength: 500 },
            markedDoneAt: { bsonType: ['date', 'null'] },
            createdAt: { bsonType: 'date' },
            updatedAt: { bsonType: 'date' },
            schemaVersion: { bsonType: ['int', 'long', 'double'], enum: [1] },
          },
        },
      },
    });
    await db
      .collection('account_month_reconciliations')
      .createIndex(
        { ownerId: 1, accountId: 1, yearMonth: 1 },
        { unique: true, name: 'reconciliations_owner_account_month_unique' },
      );
  });

  await applyMigration(db, '0014-transaction-flags-and-tags', 14, async () => {
    await ensureCollection(db, {
      name: 'transactions',
      validator: transactionValidator(true, true, true, true, 4000, true, true, true, true),
    });
    await db
      .collection('transactions')
      .createIndex(
        { ownerId: 1, flag: 1, transactionDate: -1 },
        { name: 'transactions_owner_flag_date' },
      );
  });

  await applyMigration(db, '0015-scheduler-and-recurring-autopost', 15, async () => {
    await ensureCollection(db, {
      name: 'recurring_schedules',
      validator: {
        $jsonSchema: {
          bsonType: 'object',
          required: [
            'ownerId',
            'name',
            'type',
            'accountId',
            'categoryId',
            'amountMinorUnits',
            'currency',
            'cadence',
            'startDate',
            'nextDueDate',
            'lastPaidDate',
            'anchorDay',
            'anchorMonth',
            'status',
            'idempotencyKey',
            'idempotencyFingerprint',
            'createdAt',
            'updatedAt',
            'schemaVersion',
          ],
          properties: {
            ownerId: { bsonType: 'string', minLength: 1 },
            name: { bsonType: 'string', minLength: 1, maxLength: 80 },
            type: { enum: ['income', 'expense'] },
            accountId: { bsonType: 'objectId' },
            categoryId: { bsonType: 'objectId' },
            amountMinorUnits: { bsonType: ['int', 'long', 'double'], minimum: 1 },
            currency: { bsonType: 'string', pattern: '^[A-Z]{3}$' },
            cadence: { enum: ['weekly', 'biweekly', 'monthly', 'quarterly', 'yearly'] },
            startDate: { bsonType: 'date' },
            nextDueDate: { bsonType: 'date' },
            lastPaidDate: { bsonType: ['date', 'null'] },
            anchorDay: { bsonType: ['int', 'long', 'double'], minimum: 1, maximum: 31 },
            anchorMonth: { bsonType: ['int', 'long', 'double'], minimum: 0, maximum: 11 },
            status: { enum: ['active', 'paused'] },
            autoPost: { bsonType: 'bool' },
            idempotencyKey: { bsonType: 'string', minLength: 36, maxLength: 36 },
            idempotencyFingerprint: { bsonType: 'string', minLength: 64, maxLength: 64 },
            createdAt: { bsonType: 'date' },
            updatedAt: { bsonType: 'date' },
            schemaVersion: { bsonType: ['int', 'long', 'double'], enum: [1] },
          },
        },
      },
    });

    await db
      .collection('recurring_schedules')
      .createIndex(
        { status: 1, autoPost: 1, nextDueDate: 1 },
        { name: 'recurring_schedules_autopost_due' },
      );

    await ensureCollection(db, {
      name: 'scheduled_jobs',
      validator: {
        $jsonSchema: {
          bsonType: 'object',
          required: ['jobName', 'updatedAt'],
          properties: {
            jobName: { bsonType: 'string', minLength: 1, maxLength: 80 },
            lockedUntil: { bsonType: ['date', 'null'] },
            lockedBy: { bsonType: ['string', 'null'], maxLength: 120 },
            lastRunAt: { bsonType: ['date', 'null'] },
            lastStatus: { enum: ['ok', 'error', null] },
            lastDurationMs: { bsonType: ['int', 'long', 'double', 'null'], minimum: 0 },
            lastSummary: { bsonType: ['string', 'null'], maxLength: 500 },
            lastError: { bsonType: ['string', 'null'], maxLength: 500 },
            updatedAt: { bsonType: 'date' },
          },
        },
      },
    });

    await db
      .collection('scheduled_jobs')
      .createIndex({ jobName: 1 }, { unique: true, name: 'scheduled_jobs_name_unique' });
  });

  await applyMigration(db, '0016-account-opening-balance-date', 16, async () => {
    await ensureCollection(db, {
      name: 'accounts',
      validator: {
        $jsonSchema: {
          bsonType: 'object',
          required: [
            'ownerId',
            'name',
            'normalizedName',
            'type',
            'currency',
            'openingBalanceMinorUnits',
            'archived',
            'createdAt',
            'updatedAt',
            'schemaVersion',
          ],
          properties: {
            ownerId: { bsonType: 'string', minLength: 1 },
            name: { bsonType: 'string', minLength: 1, maxLength: 80 },
            normalizedName: { bsonType: 'string', minLength: 1, maxLength: 80 },
            institution: { bsonType: 'string', maxLength: 80 },
            type: {
              enum: [
                'checking',
                'savings',
                'cash',
                'credit-card',
                'gift-card',
                'investment',
                'other',
              ],
            },
            currency: { bsonType: 'string', pattern: '^[A-Z]{3}$' },
            openingBalanceMinorUnits: { bsonType: ['int', 'long', 'double'] },
            openingBalanceDate: { bsonType: ['date', 'null'] },
            creditLimitMinorUnits: { bsonType: ['int', 'long', 'double', 'null'], minimum: 1 },
            statementClosingDay: {
              bsonType: ['int', 'long', 'double', 'null'],
              minimum: 1,
              maximum: 31,
            },
            paymentDueDay: {
              bsonType: ['int', 'long', 'double', 'null'],
              minimum: 1,
              maximum: 31,
            },
            archived: { bsonType: 'bool' },
            recycledAt: { bsonType: ['date', 'null'] },
            createdAt: { bsonType: 'date' },
            updatedAt: { bsonType: 'date' },
            schemaVersion: { bsonType: ['int', 'long', 'double'], enum: [1] },
          },
        },
      },
    });
  });

  await applyMigration(db, '0017-account-month-statements', 17, async () => {
    await ensureCollection(db, {
      name: 'account_month_statements',
      validator: {
        $jsonSchema: {
          bsonType: 'object',
          required: [
            'ownerId',
            'accountId',
            'yearMonth',
            'storageKey',
            'fileName',
            'contentType',
            'sizeBytes',
            'uploadedBy',
            'createdAt',
            'schemaVersion',
          ],
          properties: {
            ownerId: { bsonType: 'string', minLength: 1 },
            accountId: { bsonType: 'objectId' },
            yearMonth: { bsonType: 'string', pattern: '^\\d{4}-\\d{2}$' },
            storageKey: { bsonType: 'string', minLength: 1, maxLength: 500 },
            fileName: { bsonType: 'string', minLength: 1, maxLength: 160 },
            contentType: {
              enum: [
                'application/pdf',
                'image/jpeg',
                'image/png',
                'image/webp',
                'text/csv',
                'text/plain',
              ],
            },
            sizeBytes: { bsonType: ['int', 'long', 'double'], minimum: 1, maximum: 10485760 },
            uploadedBy: { bsonType: 'string', minLength: 1, maxLength: 120 },
            createdAt: { bsonType: 'date' },
            schemaVersion: { bsonType: ['int', 'long', 'double'], enum: [1] },
          },
        },
      },
    });
    await db
      .collection('account_month_statements')
      .createIndex(
        { ownerId: 1, accountId: 1, yearMonth: 1, createdAt: -1 },
        { name: 'statements_owner_account_month_created' },
      );
  });

  await applyMigration(db, '0018-credit-card-cash-payments', 18, async () => {
    await ensureCollection(db, {
      name: 'transactions',
      validator: transactionValidator(true, true, true, true, 4000, true, true, true, true, true),
    });
  });

  await applyMigration(db, '0019-transaction-payment-method', 19, async () => {
    await ensureCollection(db, {
      name: 'transactions',
      validator: transactionValidator(
        true,
        true,
        true,
        true,
        4000,
        true,
        true,
        true,
        true,
        true,
        true,
      ),
    });
  });

  await applyMigration(db, '0020-direct-deposit-payment-method', 20, async () => {
    await ensureCollection(db, {
      name: 'transactions',
      validator: transactionValidator(
        true,
        true,
        true,
        true,
        4000,
        true,
        true,
        true,
        true,
        true,
        true,
      ),
    });
  });
}

const appliedMigrations = new Map<string, Promise<void>>();

export async function applyFinanceMigrations(db: Db): Promise<void> {
  const databaseName = db.databaseName;
  let migration = appliedMigrations.get(databaseName);
  if (!migration) {
    migration = applyMigrations(db);
    appliedMigrations.set(databaseName, migration);
    void migration.catch(() => appliedMigrations.delete(databaseName));
  }
  await migration;
}
