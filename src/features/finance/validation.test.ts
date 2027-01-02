import { describe, expect, it } from 'vitest';
import {
  InputValidationError,
  normalizeName,
  parseAccountInput,
  parseBudgetInput,
  parseCategoryInput,
  parseCsvImportInput,
  parseMerchantInput,
  parseMoneyInput,
  parseMonthReconciliationInput,
  parseLoanInput,
  parseLoanPaymentInput,
  parseObjectJson,
  parsePaycheckTemplateInput,
  parsePositiveMoneyInput,
  parseRecurringPaymentInput,
  parseRecurringScheduleInput,
  parseRefundInput,
  parseTransactionFilters,
  parseTransactionInput,
  parseUpdateAccountInput,
  parseUpdateMerchantInput,
  parseUpdateTransactionInput,
  parseVoidReason,
} from './validation';

describe('finance input validation', () => {
  it('validates loan interest methods, rates, terms, and dates', () => {
    expect(
      parseLoanInput({
        name: 'Auto loan',
        lender: 'Credit union',
        type: 'auto',
        currency: 'USD',
        principal: '25000.00',
        annualRatePercent: '6.75',
        termMonths: '60',
        interestMethod: 'fixed-apr',
        originationDate: '2026-01-01',
        firstPaymentDate: '2026-02-01',
      }),
    ).toMatchObject({ annualRatePercent: '6.75', termMonths: 60 });

    expect(
      parseLoanInput({
        name: 'Personal loan',
        lender: 'Example lender',
        type: 'personal',
        currency: 'USD',
        principal: '500.00',
        annualRatePercent: '',
        termMonths: '',
        interestMethod: 'manual',
        originationDate: '2026-01-01',
        firstPaymentDate: '2026-01-15',
      }),
    ).toMatchObject({ annualRatePercent: '', termMonths: null });

    expect(() =>
      parseLoanInput({
        name: 'Auto loan',
        lender: 'Credit union',
        type: 'auto',
        currency: 'USD',
        principal: '25000.00',
        annualRatePercent: '6.75',
        termMonths: '60',
        interestMethod: 'fixed-apr',
        originationDate: '2026-02-01',
        firstPaymentDate: '2026-01-01',
      }),
    ).toThrow('First payment date must be on or after the origination date.');

    const tomorrow = new Date();
    tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
    const tomorrowDate = tomorrow.toISOString().slice(0, 10);
    expect(() =>
      parseLoanInput({
        name: 'Future loan',
        lender: 'Credit union',
        type: 'auto',
        currency: 'USD',
        principal: '25000.00',
        annualRatePercent: '6.75',
        termMonths: '60',
        interestMethod: 'fixed-apr',
        originationDate: tomorrowDate,
        firstPaymentDate: tomorrowDate,
      }),
    ).toThrow('Origination date cannot be in the future.');
  });

  it('validates loan payment accounts, amounts, and statement interest', () => {
    expect(
      parseLoanPaymentInput({
        accountId: '64f000000000000000000001',
        amount: '450.00',
        interestAmount: '50.00',
        description: 'Auto loan payment',
        transactionDate: '2026-04-12',
      }),
    ).toMatchObject({ amount: '450.00', interestAmount: '50.00' });
    expect(() =>
      parseLoanPaymentInput({
        accountId: 'not-an-account',
        amount: '450.00',
        description: 'Auto loan payment',
        transactionDate: '2026-04-12',
      }),
    ).toThrow('Choose a valid account.');
  });

  it('rejects missing APR, malformed rates, and invalid fixed loan terms', () => {
    const loan = {
      name: 'Auto loan',
      lender: 'Credit union',
      type: 'auto',
      currency: 'USD',
      principal: '25000.00',
      annualRatePercent: '',
      termMonths: '60',
      interestMethod: 'fixed-apr',
      originationDate: '2026-01-01',
      firstPaymentDate: '2026-02-01',
    };
    expect(() => parseLoanInput(loan)).toThrow('Enter the annual interest rate');
    expect(() => parseLoanInput({ ...loan, annualRatePercent: '6.753' })).toThrow(
      'up to two decimal places',
    );
    expect(() => parseLoanInput({ ...loan, annualRatePercent: '1000.01' })).toThrow(
      'must not exceed 1000%',
    );
    expect(() => parseLoanInput({ ...loan, annualRatePercent: '6.75', termMonths: '' })).toThrow(
      'between 1 and 600 months',
    );
  });

  it('normalizes names for duplicate detection', () => {
    expect(normalizeName('  Everyday   Checking  ')).toBe('everyday checking');
    expect(normalizeName('Café')).toBe('café');
  });

  it('normalizes account currency and treats card balances as amounts owed', () => {
    expect(
      parseAccountInput({
        name: 'Travel card',
        institution: 'Example Bank',
        type: 'credit-card',
        currency: 'usd',
        openingBalanceMinorUnits: 12500,
      }),
    ).toMatchObject({ currency: 'USD', openingBalanceMinorUnits: -12500 });
  });

  it('rejects unsupported account types and currencies', () => {
    expect(() =>
      parseAccountInput({
        name: 'Unknown',
        type: 'wallet',
        currency: 'USD',
        openingBalanceMinorUnits: 100,
      }),
    ).toThrow('Choose a valid account type.');
    expect(() =>
      parseAccountInput({
        name: 'Unknown',
        type: 'checking',
        currency: 'ZZZ',
        openingBalanceMinorUnits: 100,
      }),
    ).toThrow('Enter a supported currency code.');
  });

  it('parses amounts using the currency fraction rules', () => {
    expect(parseMoneyInput('125.4', 'USD')).toBe(12540);
    expect(parseMoneyInput('-1.25', 'USD')).toBe(-125);
    expect(parseMoneyInput('125', 'JPY')).toBe(125);
    expect(() => parseMoneyInput('1.234', 'USD')).toThrow('supports up to 2 decimal places');
    expect(() => parseMoneyInput('1e2', 'USD')).toThrow(InputValidationError);
    expect(parsePositiveMoneyInput('0.01', 'USD')).toBe(1);
    expect(() => parsePositiveMoneyInput('0', 'USD')).toThrow('must be greater than zero');
    expect(() => parsePositiveMoneyInput('-1', 'USD')).toThrow('must be greater than zero');
  });

  it('validates transaction links, transfer pairs, and calendar dates', () => {
    expect(
      parseTransactionInput({
        type: 'transfer',
        accountId: '64f000000000000000000001',
        destinationAccountId: '64f000000000000000000002',
        amount: '100.00',
        description: 'Move to savings',
        transactionDate: '2026-04-12',
      }),
    ).toMatchObject({ type: 'transfer', amount: '100.00' });
    expect(() =>
      parseTransactionInput({
        type: 'expense',
        accountId: '64f000000000000000000001',
        categoryId: '64f000000000000000000002',
        amount: '15',
        description: 'Lunch',
        transactionDate: '2026-02-30',
      }),
    ).toThrow('Choose a valid transaction date.');
    expect(() =>
      parseTransactionInput({
        type: 'transfer',
        accountId: '64f000000000000000000001',
        destinationAccountId: '64f000000000000000000001',
        amount: '15',
        description: 'Self transfer',
        transactionDate: '2026-04-12',
      }),
    ).toThrow('two different accounts');
  });

  it('validates refund amounts, accounts, and real calendar dates', () => {
    expect(
      parseRefundInput({
        accountId: '64f000000000000000000001',
        amount: '15.25',
        description: 'Store refund',
        notes: 'Returned item',
        transactionDate: '2026-04-15',
      }),
    ).toMatchObject({ amount: '15.25', description: 'Store refund' });
    expect(() =>
      parseRefundInput({
        accountId: 'bad-id',
        amount: '15.25',
        description: 'Store refund',
        transactionDate: '2026-04-15',
      }),
    ).toThrow('Choose a valid account.');
    expect(() =>
      parseRefundInput({
        accountId: '64f000000000000000000001',
        amount: '15.25',
        description: 'Store refund',
        transactionDate: '2026-02-30',
      }),
    ).toThrow('Choose a valid refund date.');
  });

  it('validates recurring schedule types, cadence, links, and start dates', () => {
    expect(
      parseRecurringScheduleInput({
        name: 'Apartment rent',
        type: 'expense',
        accountId: '64f000000000000000000001',
        categoryId: '64f000000000000000000002',
        amount: '1850.00',
        cadence: 'monthly',
        startDate: '2026-04-01',
      }),
    ).toMatchObject({ name: 'Apartment rent', cadence: 'monthly', type: 'expense' });
    expect(() =>
      parseRecurringScheduleInput({
        name: 'Bad schedule',
        type: 'transfer',
        accountId: '64f000000000000000000001',
        categoryId: '64f000000000000000000002',
        amount: '10.00',
        cadence: 'daily',
        startDate: '2026-02-30',
      }),
    ).toThrow('Choose income or expense.');
    expect(() =>
      parseRecurringPaymentInput({ transactionDate: '2026-02-30', dueDate: '2026-04-01' }),
    ).toThrow('Choose a valid payment date.');
  });

  it('validates transaction filters and bounds date pagination inputs', () => {
    const filters = new URLSearchParams('type=expense&from=2026-01-01&to=2026-01-31&page=2');
    expect(parseTransactionFilters(filters)).toMatchObject({
      page: 2,
      pageSize: 25,
      type: 'expense',
    });
    expect(parseTransactionFilters(new URLSearchParams('type=refund')).type).toBe('refund');
    expect(parseTransactionFilters(new URLSearchParams('includeVoided=false')).includeVoided).toBe(
      false,
    );
    expect(parseTransactionFilters(new URLSearchParams('includeVoided=true')).includeVoided).toBe(
      true,
    );
    expect(
      parseTransactionFilters(new URLSearchParams('paymentMethod=apple-pay')).paymentMethod,
    ).toBe('apple-pay');
    expect(() => parseTransactionFilters(new URLSearchParams('paymentMethod=bitcoin'))).toThrow(
      'Choose a valid payment method.',
    );
    expect(
      parseTransactionFilters(new URLSearchParams('paymentMethod=apple-pay')).paymentMethod,
    ).toBe('apple-pay');
    expect(() => parseTransactionFilters(new URLSearchParams('paymentMethod=bitcoin'))).toThrow(
      'Choose a valid payment method.',
    );
    expect(() =>
      parseTransactionFilters(new URLSearchParams('from=2026-03-01&to=2026-02-01')),
    ).toThrow('End date must be on or after the start date.');
  });

  it('validates and constrains category presentation values', () => {
    expect(
      parseCategoryInput({ name: 'Childcare', type: 'expense', icon: 'home', color: 'pink' }),
    ).toEqual({
      name: 'Childcare',
      type: 'expense',
      icon: 'home',
      color: 'pink',
    });
    expect(
      parseCategoryInput({ name: 'Income', type: 'income', icon: '<script>', color: 'neon' }),
    ).toMatchObject({
      icon: 'dots',
      color: 'gray',
    });
  });

  it('accepts only JSON objects for API mutation payloads', () => {
    expect(parseObjectJson('{"name":"Savings"}')).toEqual({ name: 'Savings' });
    expect(() => parseObjectJson('[]')).toThrow('Request body must be a JSON object.');
    expect(() => parseObjectJson('{')).toThrow('Request body must be valid JSON.');
    expect(() => parseObjectJson(' '.repeat(16_385))).toThrow('Request body is too large.');
  });

  it('validates account and transaction update payloads including long markdown notes', () => {
    expect(
      parseUpdateAccountInput({
        name: 'Primary Checking',
        institution: 'Credit Union',
        type: 'checking',
      }),
    ).toEqual({
      name: 'Primary Checking',
      institution: 'Credit Union',
      type: 'checking',
    });
    expect(parseUpdateAccountInput({ institution: '  ' })).toEqual({ institution: '' });
    expect(parseUpdateAccountInput({ institution: 'a'.repeat(90) })).toEqual({
      institution: 'a'.repeat(80),
    });
    expect(() => parseUpdateAccountInput(null)).toThrow('Account details are required.');
    expect(() => parseUpdateAccountInput({})).toThrow(
      'Provide at least one account field to update.',
    );
    expect(() => parseUpdateAccountInput({ type: 'crypto' })).toThrow(
      'Choose a valid account type.',
    );
    expect(() => parseUpdateAccountInput({ institution: 123 })).toThrow(
      'Institution must be text.',
    );

    const markdown = '## Summary\n\n- Item 1\n- **Bold** `code`\n\n'.repeat(40);
    expect(
      parseUpdateTransactionInput({
        description: 'Updated groceries',
        notes: markdown,
        categoryId: '64f000000000000000000002',
        transactionDate: '2026-04-12',
      }),
    ).toMatchObject({
      description: 'Updated groceries',
      notes: markdown.trim(),
      categoryId: '64f000000000000000000002',
    });
    expect(() => parseUpdateTransactionInput(null)).toThrow('Transaction details are required.');
    expect(() => parseUpdateTransactionInput({})).toThrow(
      'Provide at least one transaction field to update.',
    );
    expect(() => parseUpdateTransactionInput({ notes: 42 })).toThrow('Notes must be text.');
    expect(() => parseUpdateTransactionInput({ notes: 'x'.repeat(4001) })).toThrow(
      'Notes must be 4000 characters or fewer.',
    );
    expect(() => parseUpdateTransactionInput({ categoryId: 'bad-id' })).toThrow(
      'Choose a valid category.',
    );
    expect(() => parseUpdateTransactionInput({ transactionDate: '2026-02-30' })).toThrow(
      'Choose a valid transaction date.',
    );
    expect(() => parseTransactionFilters(new URLSearchParams('type=invalid'))).toThrow(
      'Choose income, expense, transfer, refund, or loan payment.',
    );
    expect(() => parseTransactionFilters(new URLSearchParams('from=2026-02-30'))).toThrow(
      'Enter a valid start date.',
    );
    expect(() => parseTransactionFilters(new URLSearchParams(`q=${'a'.repeat(81)}`))).toThrow(
      'Search is limited to 80 characters.',
    );
    expect(() => parseTransactionFilters(new URLSearchParams('page=0'))).toThrow(
      'Choose a valid transaction page.',
    );
  });

  it('supports gift-card accounts, merchants, inline gift-card refunds, and income breakdowns', () => {
    expect(
      parseAccountInput({
        name: 'Walmart Gift Card',
        institution: 'Walmart',
        type: 'gift-card',
        currency: 'USD',
        openingBalanceMinorUnits: 5000,
      }),
    ).toMatchObject({ type: 'gift-card', institution: 'Walmart', openingBalanceMinorUnits: 5000 });

    expect(parseMerchantInput({ name: '  Walmart  ' })).toEqual({ name: 'Walmart' });
    expect(() => parseMerchantInput({ name: '' })).toThrow('Merchant name is required.');
    expect(parseUpdateMerchantInput({ name: 'Target' })).toEqual({ name: 'Target' });

    expect(
      parseRefundInput({
        newGiftCard: { name: 'Target Gift Card', institution: 'Target' },
        amount: '24.50',
        description: 'Return to gift card',
        notes: '',
        transactionDate: '2026-04-20',
      }),
    ).toMatchObject({
      newGiftCard: { name: 'Target Gift Card', institution: 'Target' },
      amount: '24.50',
    });

    expect(
      parseTransactionInput({
        type: 'expense',
        accountId: '64f000000000000000000001',
        categoryId: '64f000000000000000000002',
        merchantName: 'Walmart',
        amount: '42.10',
        description: 'Groceries',
        transactionDate: '2026-04-12',
      }),
    ).toMatchObject({ merchantName: 'Walmart' });

    expect(
      parseTransactionInput({
        type: 'income',
        accountId: '64f000000000000000000001',
        categoryId: '64f000000000000000000003',
        amount: '3200.00',
        grossAmount: '4500.00',
        incomeDeductions: [
          { label: 'Federal income tax', kind: 'tax', payer: 'employee', amount: '800.00' },
          { label: '401(k) contribution', kind: 'benefit', payer: 'employee', amount: '500.00' },
          { label: 'Employer 401(k) match', kind: 'benefit', payer: 'employer', amount: '250.00' },
        ],
        description: 'Biweekly paycheck',
        transactionDate: '2026-04-15',
      }),
    ).toMatchObject({
      grossAmount: '4500.00',
      incomeDeductions: [
        { label: 'Federal income tax', kind: 'tax', payer: 'employee', amount: '800.00' },
        { label: '401(k) contribution', kind: 'benefit', payer: 'employee', amount: '500.00' },
        { label: 'Employer 401(k) match', kind: 'benefit', payer: 'employer', amount: '250.00' },
      ],
    });

    expect(
      parseTransactionFilters(new URLSearchParams('merchantId=64f000000000000000000009')),
    ).toMatchObject({ merchantId: '64f000000000000000000009' });
  });

  it('validates credit card details, splits, budgets, paycheck templates, voids, and CSV import', () => {
    expect(
      parseAccountInput({
        name: 'Sapphire',
        institution: 'Chase',
        type: 'credit-card',
        currency: 'USD',
        openingBalanceMinorUnits: 50000,
        creditLimit: '10000.00',
        statementClosingDay: '20',
        paymentDueDay: '15',
      }),
    ).toMatchObject({
      creditLimitMinorUnits: 1_000_000,
      statementClosingDay: 20,
      paymentDueDay: 15,
    });

    expect(
      parseTransactionInput({
        type: 'expense',
        accountId: '64f000000000000000000001',
        categoryId: '64f000000000000000000002',
        amount: '100.00',
        splits: [
          { categoryId: '64f000000000000000000002', amount: '60.00', note: 'Groceries' },
          { categoryId: '64f000000000000000000003', amount: '40.00', note: 'Household' },
        ],
        description: 'Walmart run',
        transactionDate: '2026-04-10',
      }),
    ).toMatchObject({
      splits: [
        { categoryId: '64f000000000000000000002', amount: '60.00', note: 'Groceries' },
        { categoryId: '64f000000000000000000003', amount: '40.00', note: 'Household' },
      ],
    });

    expect(
      parseBudgetInput({
        categoryId: '64f000000000000000000002',
        currency: 'usd',
        monthlyLimit: '600.00',
      }),
    ).toEqual({
      categoryId: '64f000000000000000000002',
      currency: 'USD',
      monthlyLimit: '600.00',
    });

    expect(
      parsePaycheckTemplateInput({
        name: 'Biweekly Salary',
        accountId: '64f000000000000000000001',
        categoryId: '64f000000000000000000003',
        amount: '3000.00',
        grossAmount: '4000.00',
        incomeDeductions: [
          { label: 'Federal tax', kind: 'tax', payer: 'employee', amount: '1000.00' },
        ],
        description: 'Paycheck',
      }),
    ).toMatchObject({ name: 'Biweekly Salary', amount: '3000.00', grossAmount: '4000.00' });

    expect(parseVoidReason({ reason: '  Duplicate entry  ' })).toBe('Duplicate entry');
    expect(() => parseVoidReason({ reason: 'x'.repeat(241) })).toThrow('240 characters or fewer');

    expect(
      parseCsvImportInput({
        rows: [
          {
            type: 'expense',
            accountId: '64f000000000000000000001',
            categoryId: '64f000000000000000000002',
            amount: '25.50',
            description: 'Target',
            transactionDate: '2026-03-14',
          },
        ],
      }),
    ).toHaveLength(1);

    expect(
      parseTransactionInput({
        type: 'expense',
        accountId: '64f000000000000000000001',
        categoryId: '64f000000000000000000002',
        amount: '89.99',
        description: 'Laptop stand',
        notes: 'Keep receipt for reimbursement',
        flag: 'reimbursable',
        tags: '#work-setup, Home Office, work-setup',
        transactionDate: '2026-04-12',
      }),
    ).toMatchObject({
      flag: 'reimbursable',
      tags: ['work-setup', 'Home Office'],
    });

    expect(
      parseTransactionFilters(new URLSearchParams('flag=needs-review&tag=warranty')),
    ).toMatchObject({ flag: 'needs-review', tag: 'warranty' });

    const withTime = parseTransactionInput({
      type: 'expense',
      accountId: '64f000000000000000000001',
      categoryId: '64f000000000000000000002',
      amount: '12.50',
      description: 'Afternoon coffee',
      transactionDate: '2026-04-12',
      transactionTime: '14:35',
    });
    expect(withTime.transactionDate.toISOString()).toBe('2026-04-12T14:35:00.000Z');

    const withOpeningDate = parseAccountInput({
      name: 'Backfill Checking',
      institution: 'Chase',
      type: 'checking',
      currency: 'USD',
      openingBalanceMinorUnits: 400_000,
      openingBalanceDate: '2026-12-01',
      expectedClosingMinorUnits: 500_000,
    });
    expect(withOpeningDate.openingBalanceDate?.toISOString()).toBe('2026-12-01T00:00:00.000Z');
    expect(withOpeningDate.expectedClosingMinorUnits).toBe(500_000);
  });

  it('covers error branches and edge cases across account, merchant, reconciliation, budget, paycheck, and CSV validators', () => {
    // parseAccountInput error branches
    expect(() =>
      parseAccountInput({
        name: 'Card',
        institution: 'Bank',
        type: 'credit-card',
        currency: 'USD',
        openingBalanceMinorUnits: 1000,
        expectedClosingMinorUnits: 1.5,
      }),
    ).toThrow(InputValidationError);
    expect(() =>
      parseAccountInput({
        name: 'Card',
        institution: 'Bank',
        type: 'credit-card',
        currency: 'USD',
        openingBalanceMinorUnits: 1000,
        expectedClosingMinorUnits: Number.MAX_SAFE_INTEGER,
      }),
    ).toThrow(InputValidationError);
    expect(
      parseAccountInput({
        name: 'Card',
        institution: 'Bank',
        type: 'credit-card',
        currency: 'USD',
        openingBalanceMinorUnits: 1000,
        expectedClosingMinorUnits: 2500,
        creditLimitMinorUnits: 500_000,
      }),
    ).toMatchObject({ expectedClosingMinorUnits: -2500, creditLimitMinorUnits: 500_000 });
    expect(() =>
      parseAccountInput({
        name: 'Card',
        institution: 'Bank',
        type: 'credit-card',
        currency: 'USD',
        openingBalanceMinorUnits: 1000,
        statementClosingDay: 35,
      }),
    ).toThrow(InputValidationError);

    // parseUpdateAccountInput
    expect(() => parseUpdateAccountInput(null)).toThrow(InputValidationError);
    expect(() => parseUpdateAccountInput({})).toThrow(InputValidationError);
    expect(() => parseUpdateAccountInput({ institution: 123 })).toThrow(InputValidationError);
    expect(() => parseUpdateAccountInput({ type: 'invalid' })).toThrow(InputValidationError);
    expect(() => parseUpdateAccountInput({ openingBalanceMinorUnits: 1.5 })).toThrow(
      InputValidationError,
    );
    expect(() => parseUpdateAccountInput({ openingBalanceDate: 123 })).toThrow(
      InputValidationError,
    );
    expect(() => parseUpdateAccountInput({ creditLimitMinorUnits: -10 })).toThrow(
      InputValidationError,
    );
    expect(
      parseUpdateAccountInput({
        name: 'Updated',
        institution: 'Chase',
        type: 'checking',
        openingBalanceMinorUnits: 10000,
        openingBalanceDate: '2026-12-01',
        creditLimitMinorUnits: null,
        statementClosingDay: null,
        paymentDueDay: 15,
      }),
    ).toMatchObject({
      name: 'Updated',
      openingBalanceMinorUnits: 10000,
      creditLimitMinorUnits: null,
      paymentDueDay: 15,
    });
    expect(parseUpdateAccountInput({ openingBalanceDate: '' })).toMatchObject({
      openingBalanceDate: null,
    });

    // parseMerchantInput & parseUpdateMerchantInput
    expect(() => parseMerchantInput(null)).toThrow(InputValidationError);
    expect(() => parseUpdateMerchantInput(null)).toThrow(InputValidationError);
    expect(() => parseUpdateMerchantInput({})).toThrow(InputValidationError);
    expect(parseMerchantInput({ name: '  Costco  ' })).toEqual({ name: 'Costco' });
    expect(parseUpdateMerchantInput({ name: 'Target' })).toEqual({ name: 'Target' });

    // parseMonthReconciliationInput
    expect(() => parseMonthReconciliationInput(null)).toThrow(InputValidationError);
    expect(() =>
      parseMonthReconciliationInput({
        accountId: '64f000000000000000000001',
        yearMonth: '2026-13',
        status: 'open',
      }),
    ).toThrow(InputValidationError);
    expect(() =>
      parseMonthReconciliationInput({
        accountId: '64f000000000000000000001',
        yearMonth: '2026-12',
        status: 'bad',
      }),
    ).toThrow(InputValidationError);
    expect(() =>
      parseMonthReconciliationInput({
        accountId: '64f000000000000000000001',
        yearMonth: '2026-12',
        status: 'open',
        anchorDateTime: 'not-a-date',
      }),
    ).toThrow(InputValidationError);
    expect(() =>
      parseMonthReconciliationInput({
        accountId: '64f000000000000000000001',
        yearMonth: '2026-12',
        status: 'open',
        anchorDateTime: '2099-01-01T00:00',
      }),
    ).toThrow(InputValidationError);
    expect(
      parseMonthReconciliationInput({
        accountId: '64f000000000000000000001',
        yearMonth: '2026-12',
        status: 'done',
        expectedOpening: '1000.00',
        expectedClosing: '1200.00',
        anchorDateTime: '2026-12-01T00:00',
        notes: 'Checked',
      }),
    ).toMatchObject({
      yearMonth: '2026-12',
      status: 'done',
      expectedOpening: '1000.00',
      expectedClosing: '1200.00',
    });

    // parseBudgetInput
    expect(() => parseBudgetInput(null)).toThrow(InputValidationError);
    expect(() =>
      parseBudgetInput({
        categoryId: '64f000000000000000000002',
        currency: 'ZZZ',
        monthlyLimit: '500.00',
      }),
    ).toThrow(InputValidationError);

    // parsePaycheckTemplateInput
    expect(() => parsePaycheckTemplateInput(null)).toThrow(InputValidationError);

    // parseCsvImportInput
    expect(() => parseCsvImportInput(null)).toThrow(InputValidationError);
    expect(() => parseCsvImportInput({ rows: [] })).toThrow(InputValidationError);
    expect(() =>
      parseCsvImportInput({
        rows: [
          {
            type: 'transfer',
            accountId: '64f000000000000000000001',
            categoryId: '64f000000000000000000002',
            amount: '10.00',
            description: 'Bad type',
            transactionDate: '2026-03-14',
          },
        ],
      }),
    ).toThrow(InputValidationError);
    expect(
      parseCsvImportInput({
        rows: [
          {
            type: 'income',
            accountId: '64f000000000000000000001',
            categoryId: '64f000000000000000000002',
            amount: '120.00',
            description: 'Bonus',
            merchantName: 'Employer',
            notes: 'Q1',
            flag: 'reconciled',
            tags: ['work', '#bonus'],
            transactionDate: '2026-03-14',
            transactionTime: '09:15',
          },
        ],
      })[0],
    ).toMatchObject({
      type: 'income',
      flag: 'reconciled',
      tags: ['work', 'bonus'],
    });

    // parseTransactionInput card-payment + invalid time + tags/flags
    expect(
      parseTransactionInput({
        type: 'card-payment',
        accountId: '64f000000000000000000001',
        amount: '150.00',
        description: 'Cash payment',
        transactionDate: '2026-04-12T10:30:00Z',
      }),
    ).toMatchObject({ type: 'card-payment', description: 'Cash payment' });
    expect(() =>
      parseTransactionInput({
        type: 'expense',
        accountId: '64f000000000000000000001',
        categoryId: '64f000000000000000000002',
        amount: '10.00',
        description: 'Bad time',
        transactionDate: '2026-04-12',
        transactionTime: '25:99',
      }),
    ).toThrow(InputValidationError);
    expect(() =>
      parseTransactionInput({
        type: 'expense',
        accountId: '64f000000000000000000001',
        categoryId: '64f000000000000000000002',
        amount: '10.00',
        description: 'Bad flag',
        flag: 'invalid-flag',
        transactionDate: '2026-04-12',
      }),
    ).toThrow(InputValidationError);

    // parseUpdateTransactionInput with flag, tags, time, merchant
    expect(
      parseUpdateTransactionInput({
        description: 'Edited',
        notes: 'Updated note',
        flag: null,
        tags: ['tag1', 'tag2'],
        transactionDate: '2026-04-12',
        transactionTime: '08:45',
      }),
    ).toMatchObject({
      description: 'Edited',
      flag: null,
      tags: ['tag1', 'tag2'],
    });

    // parseTransactionFilters error branches
    expect(() => parseTransactionFilters(new URLSearchParams('flag=bad'))).toThrow(
      InputValidationError,
    );
    expect(() => parseTransactionFilters(new URLSearchParams('from=bad-date'))).toThrow(
      InputValidationError,
    );
    expect(parseVoidReason(null)).toBe('');
  });
});
