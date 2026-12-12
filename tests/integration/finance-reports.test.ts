import { afterAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { closeDatabaseConnection, getDatabase } from '../../src/features/finance/mongodb';
import {
  createAccount,
  createLoan,
  createLoanPayment,
  createRefund,
  createTransaction,
  listCategories,
} from '../../src/features/finance/repository';
import { getFinancialReport } from '../../src/features/finance/reports';

const ownerId = `reports-integration-${Date.now()}-${Math.random().toString(16).slice(2)}`;
let databaseConnected = false;

describe('financial reports against MongoDB', () => {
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

  it('groups currencies separately and accounts for refunds and loan principal/interest', async () => {
    const now = new Date();
    const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    const [categories] = await Promise.all([listCategories(ownerId)]);
    databaseConnected = true;
    const salary = categories.find((category) => category.name === 'Salary');
    const groceries = categories.find((category) => category.name === 'Groceries');
    expect(salary).toBeDefined();
    expect(groceries).toBeDefined();

    const [usdAccount, usdSavings, eurAccount] = await Promise.all([
      createAccount(ownerId, {
        name: 'Reports USD checking',
        institution: 'Test bank',
        type: 'checking',
        currency: 'USD',
        openingBalanceMinorUnits: 100_000,
      }),
      createAccount(ownerId, {
        name: 'Reports USD savings',
        institution: 'Test bank',
        type: 'savings',
        currency: 'USD',
        openingBalanceMinorUnits: 0,
      }),
      createAccount(ownerId, {
        name: 'Reports EUR checking',
        institution: 'Test bank',
        type: 'checking',
        currency: 'EUR',
        openingBalanceMinorUnits: 10_000,
      }),
    ]);

    await Promise.all([
      createTransaction(
        ownerId,
        {
          type: 'income',
          accountId: usdAccount.id,
          categoryId: salary!.id,
          amount: '1000.00',
          description: 'Monthly salary',
          notes: '',
          transactionDate: today,
        },
        randomUUID(),
      ),
      createTransaction(
        ownerId,
        {
          type: 'income',
          accountId: eurAccount.id,
          categoryId: salary!.id,
          amount: '50.00',
          description: 'EUR income',
          notes: '',
          transactionDate: today,
        },
        randomUUID(),
      ),
    ]);
    const expense = await createTransaction(
      ownerId,
      {
        type: 'expense',
        accountId: usdAccount.id,
        categoryId: groceries!.id,
        amount: '300.00',
        description: 'Groceries',
        notes: '',
        transactionDate: today,
      },
      randomUUID(),
    );
    await createRefund(
      ownerId,
      expense.id,
      {
        accountId: usdAccount.id,
        amount: '50.00',
        description: 'Partial return',
        notes: '',
        transactionDate: today,
      },
      randomUUID(),
    );
    await createTransaction(
      ownerId,
      {
        type: 'transfer',
        accountId: usdAccount.id,
        destinationAccountId: usdSavings.id,
        amount: '75.00',
        description: 'Move money to savings',
        notes: '',
        transactionDate: today,
      },
      randomUUID(),
    );

    const loan = await createLoan(
      ownerId,
      {
        name: 'Report loan',
        lender: 'Test lender',
        type: 'personal',
        currency: 'USD',
        principal: '500.00',
        annualRatePercent: '',
        termMonths: null,
        interestMethod: 'manual',
        originationDate: new Date('2025-01-01T00:00:00.000Z'),
        firstPaymentDate: today,
      },
      randomUUID(),
    );
    await createLoanPayment(
      ownerId,
      loan.id,
      {
        accountId: usdAccount.id,
        amount: '100.00',
        interestAmount: '10.00',
        description: 'Loan payment',
        notes: '',
        transactionDate: today,
      },
      randomUUID(),
    );

    const report = await getFinancialReport(ownerId, 'this-month', now);
    expect(report.currencies.map((currency) => currency.currency)).toEqual(['EUR', 'USD']);
    expect(report.currencies.find((currency) => currency.currency === 'EUR')).toMatchObject({
      currentBalanceMinorUnits: 15_000,
      incomeMinorUnits: 5_000,
      netCashFlowMinorUnits: 5_000,
    });
    const usd = report.currencies.find((currency) => currency.currency === 'USD');
    expect(usd).toMatchObject({
      currentBalanceMinorUnits: 165_000,
      incomeMinorUnits: 100_000,
      grossExpenseMinorUnits: 30_000,
      refundMinorUnits: 5_000,
      netExpenseMinorUnits: 25_000,
      loanPaymentMinorUnits: 10_000,
      loanPrincipalMinorUnits: 9_000,
      loanInterestMinorUnits: 1_000,
      netCashFlowMinorUnits: 65_000,
    });
    expect(usd?.spendingByCategory).toMatchObject([
      {
        categoryId: groceries!.id,
        categoryName: 'Groceries',
        grossExpenseMinorUnits: 30_000,
        refundMinorUnits: 5_000,
        amountMinorUnits: 25_000,
      },
    ]);
    expect(usd?.incomeByCategory).toMatchObject([
      { categoryId: salary!.id, categoryName: 'Salary', amountMinorUnits: 100_000 },
    ]);
    expect(usd?.monthly).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          incomeMinorUnits: 100_000,
          expenseMinorUnits: 30_000,
          refundMinorUnits: 5_000,
          loanPaymentMinorUnits: 10_000,
          netCashFlowMinorUnits: 65_000,
        }),
      ]),
    );
    expect(usd?.savingsRatePercent).toBe(65);
    expect(usd?.byAccount.length).toBeGreaterThanOrEqual(2);
    expect(usd?.topExpenses[0]).toMatchObject({
      description: 'Groceries',
      amountMinorUnits: 30_000,
    });
    expect(usd?.weekdaySpending).toHaveLength(7);
    expect(report.availableAccounts.length).toBeGreaterThanOrEqual(3);

    const filtered = await getFinancialReport(
      ownerId,
      {
        period: 'this-month',
        granularity: 'daily',
        accountIds: [usdAccount.id],
        types: ['expense', 'refund'],
      },
      now,
    );
    expect(filtered.currencies.map((item) => item.currency)).toEqual(['USD']);
    expect(filtered.currencies[0]).toMatchObject({
      incomeMinorUnits: 0,
      grossExpenseMinorUnits: 30_000,
      refundMinorUnits: 5_000,
      netExpenseMinorUnits: 25_000,
      loanPaymentMinorUnits: 0,
    });
    expect(filtered.granularity).toBe('daily');
  });
});
