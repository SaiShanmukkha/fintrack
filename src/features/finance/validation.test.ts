import { describe, expect, it } from 'vitest';
import {
  InputValidationError,
  normalizeName,
  parseAccountInput,
  parseCategoryInput,
  parseMoneyInput,
  parseObjectJson,
  parsePositiveMoneyInput,
  parseRecurringPaymentInput,
  parseRecurringScheduleInput,
  parseRefundInput,
  parseTransactionFilters,
  parseTransactionInput,
} from './validation';

describe('finance input validation', () => {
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
    expect(() => parseObjectJson(' '.repeat(10_001))).toThrow('Request body is too large.');
  });
});
