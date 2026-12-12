import { randomUUID } from 'node:crypto';
import { MongoClient, ObjectId } from 'mongodb';
import { afterAll, describe, expect, it } from 'vitest';
import { applyFinanceMigrations } from '../../src/features/finance/migrations';

const uri = process.env.MONGODB_URI;
if (!uri) throw new Error('Set MONGODB_URI before running finance migration integration tests.');

const client = new MongoClient(uri, { serverSelectionTimeoutMS: 15_000 });
const databaseName = `fintrack_migration_${randomUUID().replaceAll('-', '')}`;

describe('finance migrations against MongoDB', () => {
  afterAll(async () => {
    await client.db(databaseName).dropDatabase();
    await client.close();
  });

  it('backfills legacy ledger documents and creates loan indexes idempotently', async () => {
    await client.connect();
    const db = client.db(databaseName);
    const migrationLedger = db.collection<{
      _id: string;
      appliedAt: Date;
      schemaVersion: number;
    }>('schema_migrations');
    const priorMigrations = [
      '0001-accounts-and-categories',
      '0002-transaction-ledger',
      '0003-transaction-idempotency',
      '0004-linked-refunds',
      '0005-recurring-schedules',
      '0006-recurring-schedule-idempotency',
    ];
    await migrationLedger.insertMany(
      priorMigrations.map((migrationId, index) => ({
        _id: migrationId,
        appliedAt: new Date('2026-01-01T00:00:00.000Z'),
        schemaVersion: index + 1,
      })),
    );

    const transactions = db.collection('transactions');
    const legacyTransactionId = new ObjectId();
    await transactions.insertOne({
      _id: legacyTransactionId,
      ownerId: 'legacy-owner',
      type: 'expense',
      idempotencyKey: randomUUID(),
      idempotencyFingerprint: 'a'.repeat(64),
      accountId: new ObjectId(),
      destinationAccountId: null,
      categoryId: new ObjectId(),
      amountMinorUnits: 1250,
      currency: 'USD',
      description: 'Legacy transaction',
      notes: '',
      transactionDate: new Date('2026-01-15T00:00:00.000Z'),
      createdAt: new Date('2026-01-15T00:00:00.000Z'),
      refundOfTransactionId: null,
      refundedMinorUnits: 0,
      recurringScheduleId: null,
      recurringDueDate: null,
      schemaVersion: 1,
    });
    await db.collection('categories').insertMany([
      {
        _id: new ObjectId(),
        ownerId: 'legacy-owner',
        name: 'Salary',
        normalizedName: 'salary',
        type: 'income',
        isDefault: true,
      },
      {
        _id: new ObjectId(),
        ownerId: 'legacy-owner',
        name: 'Rent',
        normalizedName: 'rent',
        type: 'expense',
        isDefault: true,
      },
    ]);

    await applyFinanceMigrations(db);
    await applyFinanceMigrations(db);

    expect(await transactions.findOne({ _id: legacyTransactionId })).toMatchObject({
      loanId: null,
      principalMinorUnits: 0,
      interestMinorUnits: 0,
    });
    expect(await migrationLedger.countDocuments()).toBe(10);
    expect(await db.collection('accounts').indexExists('accounts_owner_recycled_updated')).toBe(
      true,
    );
    expect(
      await db.collection('transaction_receipts').indexExists('receipts_owner_transaction_created'),
    ).toBe(true);
    expect(
      await db
        .collection('transaction_audit_logs')
        .indexExists('audit_logs_owner_transaction_created'),
    ).toBe(true);
    expect(
      await db
        .collection('identity_session_revocations')
        .indexExists('identity_revocation_subject_unique'),
    ).toBe(true);
    expect(
      await db
        .collection('categories')
        .find({ ownerId: 'legacy-owner' })
        .project({ defaultKey: 1, _id: 0 })
        .toArray(),
    ).toEqual(
      expect.arrayContaining([{ defaultKey: 'income:salary' }, { defaultKey: 'expense:housing' }]),
    );
    expect(await db.collection('loans').listIndexes().toArray()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: 'loans_owner_status_updated' }),
        expect.objectContaining({ name: 'loans_owner_idempotency_unique' }),
      ]),
    );
    expect(await transactions.indexExists('transactions_owner_loan_date')).toBe(true);
  });
});
