import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';
import { closeDatabaseConnection, getDatabase } from '../../src/features/finance/mongodb';
import { defaultCategories } from '../../src/features/finance/types';
import {
  categoryExistsForOwner,
  createAccount,
  createCategory,
  createLoan,
  createLoanPayment,
  createRecurringSchedule,
  createRefund,
  createTransaction,
  listAccounts,
  listCategories,
  listLoans,
  listRecurringSchedules,
  listTransactions,
  recordRecurringPayment,
  setRecurringScheduleStatus,
  setAccountArchived,
  updateCategory,
} from '../../src/features/finance/repository';

const ownerId = `integration-${Date.now()}-${Math.random().toString(16).slice(2)}`;
let databaseConnected = false;

describe('finance repositories against MongoDB', () => {
  afterAll(async () => {
    if (!databaseConnected) return;
    const db = await getDatabase();
    await Promise.all([
      db.collection('accounts').deleteMany({ ownerId }),
      db.collection('categories').deleteMany({ ownerId }),
      db.collection('transactions').deleteMany({ ownerId }),
      db.collection('recurring_schedules').deleteMany({ ownerId }),
      db.collection('loans').deleteMany({ ownerId }),
    ]);
    await closeDatabaseConnection();
  });

  it('seeds categories and scopes account/category operations to their owner', async () => {
    const seeded = await listCategories(ownerId);
    databaseConnected = true;
    expect(seeded.filter((category) => category.isDefault)).toHaveLength(defaultCategories.length);
    expect(seeded.map((category) => category.name)).toEqual(
      expect.arrayContaining(['Housing', 'Internet', 'Household supplies', 'Stock compensation']),
    );

    const category = await createCategory(ownerId, {
      name: 'Pet care',
      type: 'expense',
      icon: 'heart',
      color: 'pink',
    });
    expect(await categoryExistsForOwner(ownerId, category.id)).toBe(true);
    expect(await categoryExistsForOwner(`${ownerId}-other`, category.id)).toBe(false);

    const renamed = await updateCategory(ownerId, category.id, {
      name: 'Animal care',
      type: 'income',
    });
    expect(renamed).toBe(true);
    expect((await listCategories(ownerId)).find((item) => item.id === category.id)).toMatchObject({
      name: 'Animal care',
      type: 'income',
    });

    const account = await createAccount(ownerId, {
      name: 'Household checking',
      institution: 'Local bank',
      type: 'checking',
      currency: 'USD',
      openingBalanceMinorUnits: 125050,
    });
    const savings = await createAccount(ownerId, {
      name: 'Household savings',
      institution: 'Local bank',
      type: 'savings',
      currency: 'USD',
      openingBalanceMinorUnits: 0,
    });
    const salary = seeded.find((item) => item.name === 'Salary');
    const groceries = seeded.find((item) => item.name === 'Groceries');
    expect(salary).toBeDefined();
    expect(groceries).toBeDefined();
    const paycheckInput = {
      type: 'income',
      accountId: account.id,
      categoryId: salary!.id,
      amount: '200.25',
      description: 'Paycheck',
      notes: '',
      transactionDate: new Date('2026-04-12T00:00:00.000Z'),
    } as const;
    const paycheckKey = randomUUID();
    const paycheck = await createTransaction(ownerId, paycheckInput, paycheckKey);
    const retriedPaycheck = await createTransaction(ownerId, paycheckInput, paycheckKey);
    expect(retriedPaycheck.id).toBe(paycheck.id);
    await expect(
      createTransaction(ownerId, { ...paycheckInput, amount: '201.25' }, paycheckKey),
    ).rejects.toThrow('already used with different details');
    const groceriesExpense = await createTransaction(
      ownerId,
      {
        type: 'expense',
        accountId: account.id,
        categoryId: groceries!.id,
        amount: '40.25',
        description: 'Groceries',
        notes: '',
        transactionDate: new Date('2026-04-13T00:00:00.000Z'),
      },
      randomUUID(),
    );
    const firstRefundInput = {
      accountId: account.id,
      amount: '10.00',
      description: 'Partial grocery refund',
      notes: '',
      transactionDate: new Date('2026-04-15T00:00:00.000Z'),
    } as const;
    const firstRefundKey = randomUUID();
    const firstRefund = await createRefund(
      ownerId,
      groceriesExpense.id,
      firstRefundInput,
      firstRefundKey,
    );
    const retriedRefund = await createRefund(
      ownerId,
      groceriesExpense.id,
      firstRefundInput,
      firstRefundKey,
    );
    expect(retriedRefund.id).toBe(firstRefund.id);
    await expect(
      createRefund(
        ownerId,
        groceriesExpense.id,
        { ...firstRefundInput, amount: '10.01' },
        firstRefundKey,
      ),
    ).rejects.toThrow('already used with different refund details');
    await expect(
      createRefund(
        ownerId,
        groceriesExpense.id,
        { ...firstRefundInput, amount: '30.26' },
        randomUUID(),
      ),
    ).rejects.toThrow('exceeds the remaining refundable amount');
    const finalRefund = await createRefund(
      ownerId,
      groceriesExpense.id,
      { ...firstRefundInput, amount: '30.25', description: 'Remaining grocery refund' },
      randomUUID(),
    );
    expect(firstRefund).toMatchObject({
      type: 'refund',
      refundOfTransactionId: groceriesExpense.id,
      categoryId: groceriesExpense.categoryId,
      amountMinorUnits: 1000,
    });
    expect(finalRefund.amountMinorUnits).toBe(3025);
    expect(
      (await listTransactions(ownerId, { type: 'expense' })).transactions[0].refundedMinorUnits,
    ).toBe(4025);
    const raceExpense = await createTransaction(
      ownerId,
      {
        type: 'expense',
        accountId: account.id,
        categoryId: groceries!.id,
        amount: '10.00',
        description: 'Concurrent refund test expense',
        notes: '',
        transactionDate: new Date('2026-04-16T00:00:00.000Z'),
      },
      randomUUID(),
    );
    const concurrentRefunds = await Promise.allSettled(
      [randomUUID(), randomUUID()].map((key) =>
        createRefund(
          ownerId,
          raceExpense.id,
          { ...firstRefundInput, amount: '7.00', description: 'Concurrent partial refund' },
          key,
        ),
      ),
    );
    expect(concurrentRefunds.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(
      (await listTransactions(ownerId, { type: 'expense' })).transactions.find(
        (item) => item.id === raceExpense.id,
      )?.refundedMinorUnits,
    ).toBe(700);
    const housing = seeded.find((item) => item.name === 'Housing');
    expect(housing).toBeDefined();
    const scheduleInput = {
      name: 'Apartment rent',
      type: 'expense',
      accountId: account.id,
      categoryId: housing!.id,
      amount: '50.00',
      cadence: 'monthly',
      startDate: new Date('2026-04-01T00:00:00.000Z'),
    } as const;
    const scheduleKey = randomUUID();
    const schedule = await createRecurringSchedule(ownerId, scheduleInput, scheduleKey);
    expect((await createRecurringSchedule(ownerId, scheduleInput, scheduleKey)).id).toBe(
      schedule.id,
    );
    await expect(
      createRecurringSchedule(ownerId, { ...scheduleInput, amount: '51.00' }, scheduleKey),
    ).rejects.toThrow('different schedule details');
    const paymentKey = randomUUID();
    const paymentDate = new Date('2026-04-15T00:00:00.000Z');
    const rentPayment = await recordRecurringPayment(
      ownerId,
      schedule.id,
      new Date('2026-04-01T00:00:00.000Z'),
      paymentDate,
      paymentKey,
    );
    const retriedRentPayment = await recordRecurringPayment(
      ownerId,
      schedule.id,
      new Date('2026-04-01T00:00:00.000Z'),
      paymentDate,
      paymentKey,
    );
    expect(retriedRentPayment.id).toBe(rentPayment.id);
    expect(rentPayment).toMatchObject({
      type: 'expense',
      recurringScheduleId: schedule.id,
      recurringDueDate: '2026-04-01',
      amountMinorUnits: 5000,
    });
    expect((await listRecurringSchedules(ownerId))[0]).toMatchObject({
      id: schedule.id,
      nextDueDate: '2026-05-01',
      lastPaidDate: '2026-04-15',
    });
    expect(await setRecurringScheduleStatus(ownerId, schedule.id, 'paused')).toBe(true);
    await expect(
      recordRecurringPayment(
        ownerId,
        schedule.id,
        new Date('2026-04-01T00:00:00.000Z'),
        paymentDate,
        randomUUID(),
      ),
    ).rejects.toThrow('paused or unavailable');
    expect(await setRecurringScheduleStatus(ownerId, schedule.id, 'active')).toBe(true);
    const loanInput = {
      name: 'Auto loan',
      lender: 'Local credit union',
      type: 'auto',
      currency: 'USD',
      principal: '1000.00',
      annualRatePercent: '12.00',
      termMonths: 12,
      interestMethod: 'fixed-apr',
      originationDate: new Date('2026-04-01T00:00:00.000Z'),
      firstPaymentDate: new Date('2026-05-31T00:00:00.000Z'),
    } as const;
    const loan = await createLoan(ownerId, loanInput, randomUUID());
    expect(await listLoans(`${ownerId}-other`)).toEqual([]);
    const loanPaymentInput = {
      accountId: account.id,
      amount: '100.00',
      description: 'Auto loan payment',
      notes: '',
      transactionDate: new Date('2026-05-31T00:00:00.000Z'),
    } as const;
    const loanPaymentKey = randomUUID();
    const loanPayment = await createLoanPayment(ownerId, loan.id, loanPaymentInput, loanPaymentKey);
    expect((await createLoanPayment(ownerId, loan.id, loanPaymentInput, loanPaymentKey)).id).toBe(
      loanPayment.id,
    );
    expect(loanPayment).toMatchObject({
      type: 'loan-payment',
      loanId: loan.id,
      principalMinorUnits: 9000,
      interestMinorUnits: 1000,
      amountMinorUnits: 10000,
    });
    expect((await listLoans(ownerId))[0]).toMatchObject({
      outstandingPrincipalMinorUnits: 91000,
      totalInterestPaidMinorUnits: 1000,
      nextPaymentDate: '2026-06-30',
      paymentDayOfMonth: 31,
    });
    await createTransaction(
      ownerId,
      {
        type: 'transfer',
        accountId: account.id,
        destinationAccountId: savings.id,
        amount: '100.00',
        description: 'Move to savings',
        notes: '',
        transactionDate: new Date('2026-04-14T00:00:00.000Z'),
      },
      randomUUID(),
    );
    const updatedAccounts = await listAccounts(ownerId);
    expect(updatedAccounts.find((item) => item.id === account.id)?.currentBalanceMinorUnits).toBe(
      119775,
    );
    expect(updatedAccounts.find((item) => item.id === savings.id)?.currentBalanceMinorUnits).toBe(
      10000,
    );
    expect((await listTransactions(ownerId)).total).toBe(9);
    expect(await listRecurringSchedules(`${ownerId}-other`)).toEqual([]);
    expect((await listTransactions(`${ownerId}-other`, { type: 'refund' })).total).toBe(0);
    expect((await listTransactions(`${ownerId}-other`)).total).toBe(0);
    expect((await listTransactions(ownerId, { type: 'transfer' })).transactions).toMatchObject([
      { accountId: account.id, destinationAccountId: savings.id, amountMinorUnits: 10000 },
    ]);
    expect(await listAccounts(`${ownerId}-other`)).toEqual([]);
    expect(await setAccountArchived(ownerId, account.id, true)).toBe(true);
    expect(await listAccounts(ownerId)).toHaveLength(1);
    expect(
      (await listAccounts(ownerId, true)).find((item) => item.id === account.id),
    ).toMatchObject({
      archived: true,
      currentBalanceMinorUnits: 119775,
    });
    expect(await setAccountArchived(ownerId, account.id, false)).toBe(true);
    expect(await listAccounts(ownerId)).toHaveLength(2);
  });
});
