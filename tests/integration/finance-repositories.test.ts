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
  getAccountDetail,
  getTransactionDetail,
  listAccounts,
  listCategories,
  listLoans,
  listRecycledAccounts,
  listRecurringSchedules,
  listTransactions,
  moveAccountToRecycleBin,
  permanentlyDeleteRecycledAccount,
  recordRecurringPayment,
  restoreAccountFromRecycleBin,
  setRecurringScheduleStatus,
  setAccountArchived,
  updateCategory,
  updateTransaction,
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
      db.collection('transaction_receipts').deleteMany({ ownerId }),
      db.collection('transaction_audit_logs').deleteMany({ ownerId }),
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
    const housingToRename = seeded.find((category) => category.name === 'Housing');
    expect(housingToRename).toBeDefined();
    await updateCategory(ownerId, housingToRename!.id, { name: 'Rent' });
    const afterRename = await listCategories(ownerId);
    expect(afterRename.filter((category) => category.name === 'Housing')).toHaveLength(0);
    expect(afterRename.find((category) => category.id === housingToRename!.id)).toMatchObject({
      name: 'Rent',
      isDefault: true,
    });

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
    const creditCard = await createAccount(ownerId, {
      name: 'Household credit card',
      institution: 'Local bank',
      type: 'credit-card',
      currency: 'USD',
      openingBalanceMinorUnits: 0,
    });
    const euroAccount = await createAccount(ownerId, {
      name: 'Household EUR checking',
      institution: 'Local bank',
      type: 'checking',
      currency: 'EUR',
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
    const tomorrowUtc = new Date();
    tomorrowUtc.setUTCDate(tomorrowUtc.getUTCDate() + 1);
    tomorrowUtc.setUTCHours(0, 0, 0, 0);
    await expect(
      createTransaction(ownerId, { ...paycheckInput, transactionDate: tomorrowUtc }, randomUUID()),
    ).rejects.toThrow('Transaction date cannot be in the future');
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
    await expect(updateCategory(ownerId, groceries!.id, { type: 'income' })).rejects.toThrow(
      'cannot change after it is used',
    );
    const firstRefundInput = {
      accountId: account.id,
      amount: '10.00',
      description: 'Partial grocery refund',
      notes: '',
      transactionDate: new Date('2026-04-15T00:00:00.000Z'),
    } as const;
    await expect(
      createRefund(
        ownerId,
        groceriesExpense.id,
        { ...firstRefundInput, transactionDate: new Date('2026-04-12T00:00:00.000Z') },
        randomUUID(),
      ),
    ).rejects.toThrow('on or after the original expense date');
    await expect(
      createRefund(
        ownerId,
        groceriesExpense.id,
        { ...firstRefundInput, transactionDate: tomorrowUtc },
        randomUUID(),
      ),
    ).rejects.toThrow('Refund date cannot be in the future');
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
          {
            ...firstRefundInput,
            amount: '7.00',
            description: 'Concurrent partial refund',
            transactionDate: new Date('2026-04-17T00:00:00.000Z'),
          },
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
    await expect(updateCategory(ownerId, housing!.id, { type: 'income' })).rejects.toThrow(
      'cannot change after it is used',
    );
    const paymentKey = randomUUID();
    const paymentDate = new Date('2026-04-15T00:00:00.000Z');
    await expect(
      recordRecurringPayment(
        ownerId,
        schedule.id,
        new Date('2026-04-01T00:00:00.000Z'),
        new Date('2026-03-31T00:00:00.000Z'),
        randomUUID(),
      ),
    ).rejects.toThrow('before the schedule start date');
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
    await expect(
      recordRecurringPayment(
        ownerId,
        schedule.id,
        new Date('2026-05-01T00:00:00.000Z'),
        new Date('2026-04-14T00:00:00.000Z'),
        randomUUID(),
      ),
    ).rejects.toThrow('must be recorded in date order');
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
      transactionDate: new Date('2026-05-30T00:00:00.000Z'),
    } as const;
    await expect(
      createLoanPayment(
        ownerId,
        loan.id,
        { ...loanPaymentInput, transactionDate: tomorrowUtc },
        randomUUID(),
      ),
    ).rejects.toThrow('Payment date cannot be in the future');
    await expect(
      createLoanPayment(
        ownerId,
        loan.id,
        { ...loanPaymentInput, accountId: creditCard.id },
        randomUUID(),
      ),
    ).rejects.toThrow('cannot be funded from a credit card');
    await expect(
      createLoanPayment(
        ownerId,
        loan.id,
        { ...loanPaymentInput, accountId: euroAccount.id },
        randomUUID(),
      ),
    ).rejects.toThrow('must use the loan currency');
    await expect(
      createLoanPayment(
        ownerId,
        loan.id,
        {
          ...loanPaymentInput,
          transactionDate: new Date('2026-03-31T00:00:00.000Z'),
        },
        randomUUID(),
      ),
    ).rejects.toThrow('on or after the loan origination date');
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
    await expect(
      createLoanPayment(
        ownerId,
        loan.id,
        {
          ...loanPaymentInput,
          transactionDate: new Date('2026-05-29T00:00:00.000Z'),
        },
        randomUUID(),
      ),
    ).rejects.toThrow('must be recorded in date order');
    const secondLoanPayment = await createLoanPayment(
      ownerId,
      loan.id,
      {
        ...loanPaymentInput,
        transactionDate: new Date('2026-06-30T00:00:00.000Z'),
      },
      randomUUID(),
    );
    expect(secondLoanPayment).toMatchObject({
      principalMinorUnits: 9090,
      interestMinorUnits: 910,
      amountMinorUnits: 10000,
    });
    expect((await listLoans(ownerId)).find((item) => item.id === loan.id)).toMatchObject({
      outstandingPrincipalMinorUnits: 81910,
      totalInterestPaidMinorUnits: 1910,
      nextPaymentDate: '2026-07-31',
      paymentDayOfMonth: 31,
    });

    const manualLoan = await createLoan(
      ownerId,
      {
        name: 'Statement interest loan',
        lender: 'Community lender',
        type: 'personal',
        currency: 'USD',
        principal: '50.00',
        annualRatePercent: '',
        termMonths: null,
        interestMethod: 'manual',
        originationDate: new Date('2026-04-01T00:00:00.000Z'),
        firstPaymentDate: new Date('2026-05-15T00:00:00.000Z'),
      },
      randomUUID(),
    );
    expect(manualLoan).toMatchObject({
      annualRateBasisPoints: null,
      estimatedMonthlyPaymentMinorUnits: null,
      status: 'active',
    });
    const manualPaymentInput = {
      accountId: account.id,
      amount: '20.00',
      description: 'Statement loan payment',
      notes: '',
      transactionDate: new Date('2026-05-15T00:00:00.000Z'),
    } as const;
    await expect(
      createLoanPayment(`${ownerId}-other`, manualLoan.id, manualPaymentInput, randomUUID()),
    ).rejects.toThrow('Choose an active loan');
    await expect(
      createLoanPayment(ownerId, manualLoan.id, manualPaymentInput, randomUUID()),
    ).rejects.toThrow('Enter the interest amount from the lender statement');
    const manualPayment = await createLoanPayment(
      ownerId,
      manualLoan.id,
      { ...manualPaymentInput, interestAmount: '2.25' },
      randomUUID(),
    );
    expect(manualPayment).toMatchObject({
      principalMinorUnits: 1775,
      interestMinorUnits: 225,
      amountMinorUnits: 2000,
    });
    await expect(
      createLoanPayment(
        ownerId,
        manualLoan.id,
        {
          ...manualPaymentInput,
          amount: '40.00',
          interestAmount: '0.00',
          transactionDate: new Date('2026-06-15T00:00:00.000Z'),
        },
        randomUUID(),
      ),
    ).rejects.toThrow('exceeds the remaining principal');
    const payoffPayment = await createLoanPayment(
      ownerId,
      manualLoan.id,
      {
        ...manualPaymentInput,
        amount: '32.25',
        interestAmount: '0.00',
        transactionDate: new Date('2026-06-15T00:00:00.000Z'),
      },
      randomUUID(),
    );
    expect(payoffPayment).toMatchObject({
      principalMinorUnits: 3225,
      interestMinorUnits: 0,
      amountMinorUnits: 3225,
    });
    expect((await listLoans(ownerId)).find((item) => item.id === manualLoan.id)).toMatchObject({
      outstandingPrincipalMinorUnits: 0,
      totalInterestPaidMinorUnits: 225,
      status: 'paid-off',
    });
    await expect(setAccountArchived(ownerId, account.id, true)).rejects.toThrow(
      'Only accounts with a zero balance can be archived',
    );
    expect(await setAccountArchived(ownerId, creditCard.id, true)).toBe(true);
    expect(await setAccountArchived(ownerId, euroAccount.id, true)).toBe(true);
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
      104550,
    );
    expect(updatedAccounts.find((item) => item.id === savings.id)?.currentBalanceMinorUnits).toBe(
      10000,
    );
    expect((await listTransactions(ownerId)).total).toBe(12);
    expect(await listRecurringSchedules(`${ownerId}-other`)).toEqual([]);
    expect((await listTransactions(`${ownerId}-other`, { type: 'refund' })).total).toBe(0);
    expect((await listTransactions(`${ownerId}-other`)).total).toBe(0);
    expect((await listTransactions(ownerId, { type: 'transfer' })).transactions).toMatchObject([
      { accountId: account.id, destinationAccountId: savings.id, amountMinorUnits: 10000 },
    ]);
    expect(await listAccounts(`${ownerId}-other`)).toEqual([]);
    await expect(setAccountArchived(ownerId, account.id, true)).rejects.toThrow(
      'Only accounts with a zero balance can be archived',
    );

    const zeroBalanceAccount = await createAccount(ownerId, {
      name: 'Zero balance checking',
      institution: 'Test bank',
      type: 'checking',
      currency: 'USD',
      openingBalanceMinorUnits: 0,
    });
    expect(await setAccountArchived(ownerId, zeroBalanceAccount.id, true)).toBe(true);
    expect(
      (await listAccounts(ownerId, true)).find((item) => item.id === zeroBalanceAccount.id),
    ).toMatchObject({
      archived: true,
      currentBalanceMinorUnits: 0,
    });
    expect(await setAccountArchived(ownerId, zeroBalanceAccount.id, false)).toBe(true);

    // Account recycle bin rules: cannot delete directly, cannot recycle with transactions,
    // CAN permanently delete an empty zero-balance account once moved to recycle bin.
    const emptyDisposable = await createAccount(ownerId, {
      name: 'Temporary empty account',
      institution: 'Test bank',
      type: 'cash',
      currency: 'USD',
      openingBalanceMinorUnits: 0,
    });
    await expect(permanentlyDeleteRecycledAccount(ownerId, emptyDisposable.id)).rejects.toThrow(
      'Move this account to the recycle bin',
    );
    expect(await moveAccountToRecycleBin(ownerId, emptyDisposable.id)).toBe(true);
    expect((await listRecycledAccounts(ownerId)).map((item) => item.id)).toContain(
      emptyDisposable.id,
    );
    expect(await restoreAccountFromRecycleBin(ownerId, emptyDisposable.id)).toBe(true);
    expect(await moveAccountToRecycleBin(ownerId, emptyDisposable.id)).toBe(true);
    expect(await permanentlyDeleteRecycledAccount(ownerId, emptyDisposable.id)).toBe(true);

    await expect(moveAccountToRecycleBin(ownerId, savings.id)).rejects.toThrow(
      'Accounts with transactions or recurring schedules cannot be deleted',
    );
    const savingsDetail = await getAccountDetail(ownerId, savings.id);
    expect(savingsDetail?.account.recycledAt).toBeNull();
    expect(savingsDetail?.transactionCount).toBeGreaterThan(0);

    // Transaction detail + edit + change ledger audit trail
    const updatedGroceries = await updateTransaction(
      ownerId,
      groceriesExpense.id,
      {
        description: 'Weekly groceries updated',
        notes: '## Receipt summary\n\n- Produce\n- **Dairy**',
      },
      { id: ownerId, name: 'Integration Tester' },
    );
    expect(updatedGroceries?.transaction.description).toBe('Weekly groceries updated');
    const txDetail = await getTransactionDetail(ownerId, groceriesExpense.id);
    expect(txDetail?.transaction.description).toBe('Weekly groceries updated');
    expect(txDetail?.auditLog.some((entry) => entry.action === 'created')).toBe(true);
    expect(txDetail?.auditLog.some((entry) => entry.action === 'updated')).toBe(true);
    expect(txDetail?.auditLog.some((entry) => entry.action === 'refund_recorded')).toBe(true);
  });
});
