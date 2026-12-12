import {
  accountTypes,
  categoryTypes,
  type AccountType,
  type CategoryType,
  type CreateAccountInput,
  type CreateCategoryInput,
  type CreateRefundInput,
  type CreateRecurringScheduleInput,
  type CreateTransactionInput,
  manualTransactionTypes,
  recurringCadences,
  recurringTypes,
  transactionTypes,
  loanInterestMethods,
  loanTypes,
  type CreateLoanInput,
  type CreateLoanPaymentInput,
  type LoanInterestMethod,
  type LoanType,
  type ManualTransactionType,
  type TransactionFilters,
  type TransactionType,
  type UpdateAccountInput,
  type UpdateTransactionInput,
} from './types';

export const supportedCurrencies = ['USD', 'CAD', 'EUR', 'GBP', 'INR', 'JPY'] as const;
export const maxTransactionNotesLength = 4000;

export class InputValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InputValidationError';
  }
}

export class ConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConflictError';
  }
}

export class NotFoundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'NotFoundError';
  }
}

function text(value: unknown, label: string, maximumLength: number): string {
  if (typeof value !== 'string') throw new InputValidationError(`${label} is required.`);
  const result = value.trim();
  if (!result) throw new InputValidationError(`${label} is required.`);
  if (result.length > maximumLength) {
    throw new InputValidationError(`${label} must be ${maximumLength} characters or fewer.`);
  }
  return result;
}

export function normalizeName(value: string): string {
  return value.normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('en-US');
}

export function parseAccountInput(input: unknown): CreateAccountInput {
  if (!input || typeof input !== 'object')
    throw new InputValidationError('Account details are required.');
  const value = input as Record<string, unknown>;
  const name = text(value.name, 'Account name', 80);
  const institution =
    typeof value.institution === 'string' ? value.institution.trim().slice(0, 80) : '';
  if (typeof value.type !== 'string' || !accountTypes.includes(value.type as AccountType)) {
    throw new InputValidationError('Choose a valid account type.');
  }
  if (typeof value.currency !== 'string' || !/^[A-Za-z]{3}$/.test(value.currency)) {
    throw new InputValidationError('Enter a valid three-letter currency code.');
  }
  const currency = value.currency.toUpperCase();
  if (!supportedCurrencies.includes(currency as (typeof supportedCurrencies)[number])) {
    throw new InputValidationError('Enter a supported currency code.');
  }
  let fractionDigits: number;
  try {
    fractionDigits =
      new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions()
        .maximumFractionDigits ?? 2;
  } catch {
    throw new InputValidationError('Enter a supported currency code.');
  }
  const openingBalanceMinorUnits = value.openingBalanceMinorUnits;
  if (
    typeof openingBalanceMinorUnits !== 'number' ||
    !Number.isSafeInteger(openingBalanceMinorUnits)
  ) {
    throw new InputValidationError('Starting balance must be a valid amount.');
  }
  const scale = 10 ** fractionDigits;
  if (Math.abs(openingBalanceMinorUnits as number) > Number.MAX_SAFE_INTEGER / scale) {
    throw new InputValidationError('Starting balance is too large.');
  }
  const signedBalance =
    value.type === 'credit-card'
      ? -Math.abs(openingBalanceMinorUnits as number)
      : (openingBalanceMinorUnits as number);

  return {
    name,
    institution,
    type: value.type as AccountType,
    currency,
    openingBalanceMinorUnits: signedBalance,
  };
}

const safeIcons = new Set([
  'briefcase',
  'sparkle',
  'chart',
  'plus',
  'home',
  'basket',
  'coffee',
  'car',
  'bolt',
  'heart',
  'shield',
  'bag',
  'repeat',
  'receipt',
  'dots',
]);
const safeColors = new Set(['green', 'blue', 'purple', 'gray', 'orange', 'yellow', 'red', 'pink']);

export function parseCategoryInput(input: unknown): CreateCategoryInput {
  if (!input || typeof input !== 'object')
    throw new InputValidationError('Category details are required.');
  const value = input as Record<string, unknown>;
  const name = text(value.name, 'Category name', 48);
  if (typeof value.type !== 'string' || !categoryTypes.includes(value.type as CategoryType)) {
    throw new InputValidationError('Choose income or expense.');
  }
  const icon = typeof value.icon === 'string' && safeIcons.has(value.icon) ? value.icon : 'dots';
  const color =
    typeof value.color === 'string' && safeColors.has(value.color) ? value.color : 'gray';
  return { name, type: value.type as CategoryType, icon, color };
}

export function parseMoneyInput(value: unknown, currency: string): number {
  if (typeof value !== 'string' || !/^-?\d{1,12}(\.\d{1,4})?$/.test(value.trim())) {
    throw new InputValidationError('Enter an amount using numbers and a decimal point.');
  }
  if (!supportedCurrencies.includes(currency as (typeof supportedCurrencies)[number])) {
    throw new InputValidationError('Enter a supported currency code.');
  }
  let fractionDigits: number;
  try {
    fractionDigits =
      new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions()
        .maximumFractionDigits ?? 2;
  } catch {
    throw new InputValidationError('Enter a supported currency code.');
  }
  const trimmed = value.trim();
  const isNegative = trimmed.startsWith('-');
  const [whole, fraction = ''] = (isNegative ? trimmed.slice(1) : trimmed).split('.');
  if (fraction.length > fractionDigits) {
    throw new InputValidationError(
      `This currency supports up to ${fractionDigits} decimal places.`,
    );
  }
  const scale = BigInt(10) ** BigInt(fractionDigits);
  const absoluteMinorUnits =
    BigInt(whole) * scale + BigInt(fraction.padEnd(fractionDigits, '0') || '0');
  const minorUnits = isNegative ? -absoluteMinorUnits : absoluteMinorUnits;
  if (
    minorUnits > BigInt(Number.MAX_SAFE_INTEGER) ||
    minorUnits < BigInt(Number.MIN_SAFE_INTEGER)
  ) {
    throw new InputValidationError('Amount is too large.');
  }
  return Number(minorUnits);
}

export function parsePositiveMoneyInput(value: unknown, currency: string): number {
  const amount = parseMoneyInput(value, currency);
  if (amount <= 0) throw new InputValidationError('Transaction amount must be greater than zero.');
  return amount;
}

function parseCalendarDate(value: unknown, label: string): Date {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new InputValidationError(`Choose a valid ${label}.`);
  }
  const date = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw new InputValidationError(`Choose a valid ${label}.`);
  }
  return date;
}

export function parseLoanInput(input: unknown): CreateLoanInput {
  if (!input || typeof input !== 'object') {
    throw new InputValidationError('Loan details are required.');
  }
  const value = input as Record<string, unknown>;
  if (typeof value.type !== 'string' || !loanTypes.includes(value.type as LoanType)) {
    throw new InputValidationError('Choose a valid loan type.');
  }
  if (
    typeof value.interestMethod !== 'string' ||
    !loanInterestMethods.includes(value.interestMethod as LoanInterestMethod)
  ) {
    throw new InputValidationError('Choose an interest calculation method.');
  }
  const name = text(value.name, 'Loan name', 80);
  const lender = text(value.lender, 'Lender', 80);
  if (!supportedCurrencies.includes(value.currency as (typeof supportedCurrencies)[number])) {
    throw new InputValidationError('Choose a supported currency.');
  }
  const currency = value.currency as string;
  const principal = text(value.principal, 'Original principal', 20);
  parsePositiveMoneyInput(principal, currency);

  const annualRatePercent =
    typeof value.annualRatePercent === 'string' ? value.annualRatePercent.trim() : '';
  if (value.interestMethod === 'fixed-apr' && !annualRatePercent) {
    throw new InputValidationError('Enter the annual interest rate for fixed APR tracking.');
  }
  if (annualRatePercent && !/^\d{1,4}(\.\d{1,2})?$/.test(annualRatePercent)) {
    throw new InputValidationError('Enter an annual rate with up to two decimal places.');
  }
  const annualRateBasisPoints = annualRatePercent
    ? Number(annualRatePercent.split('.')[0]) * 100 +
      Number((annualRatePercent.split('.')[1] ?? '').padEnd(2, '0'))
    : null;
  if (annualRateBasisPoints !== null && annualRateBasisPoints > 100_000) {
    throw new InputValidationError('Annual interest rate must not exceed 1000%.');
  }

  const rawTerm = value.termMonths === undefined ? '' : String(value.termMonths).trim();
  const termMonths = rawTerm ? Number(rawTerm) : null;
  if (
    (rawTerm && (!Number.isSafeInteger(termMonths) || termMonths! < 1 || termMonths! > 600)) ||
    (value.interestMethod === 'fixed-apr' && !termMonths)
  ) {
    throw new InputValidationError('Enter a loan term between 1 and 600 months.');
  }

  const originationDate = parseCalendarDate(value.originationDate, 'origination date');
  const firstPaymentDate = parseCalendarDate(value.firstPaymentDate, 'first payment date');
  const now = new Date();
  const todayUtc = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  if (originationDate > todayUtc) {
    throw new InputValidationError('Origination date cannot be in the future.');
  }
  if (firstPaymentDate < originationDate) {
    throw new InputValidationError('First payment date must be on or after the origination date.');
  }
  return {
    name,
    lender,
    type: value.type as LoanType,
    currency,
    principal,
    annualRatePercent,
    termMonths,
    interestMethod: value.interestMethod as LoanInterestMethod,
    originationDate,
    firstPaymentDate,
  };
}

export function parseLoanPaymentInput(input: unknown): CreateLoanPaymentInput {
  if (!input || typeof input !== 'object') {
    throw new InputValidationError('Loan payment details are required.');
  }
  const value = input as Record<string, unknown>;
  const accountId = objectIdText(value.accountId, 'account');
  const amount = text(value.amount, 'Payment amount', 20);
  const interestAmount =
    typeof value.interestAmount === 'string' && value.interestAmount.trim()
      ? value.interestAmount.trim()
      : undefined;
  const description = text(value.description, 'Description', 120);
  const notes = typeof value.notes === 'string' ? value.notes.trim() : '';
  if (notes.length > maxTransactionNotesLength) {
    throw new InputValidationError(
      `Notes must be ${maxTransactionNotesLength} characters or fewer.`,
    );
  }
  return {
    accountId,
    amount,
    ...(interestAmount ? { interestAmount } : {}),
    description,
    notes,
    transactionDate: parseCalendarDate(value.transactionDate, 'payment date'),
  };
}

export function parseUpdateAccountInput(input: unknown): UpdateAccountInput {
  if (!input || typeof input !== 'object') {
    throw new InputValidationError('Account details are required.');
  }
  const value = input as Record<string, unknown>;
  const patch: UpdateAccountInput = {};
  if (value.name !== undefined) {
    patch.name = text(value.name, 'Account name', 80);
  }
  if (value.institution !== undefined) {
    if (typeof value.institution !== 'string') {
      throw new InputValidationError('Institution must be text.');
    }
    patch.institution = value.institution.trim().slice(0, 80);
  }
  if (value.type !== undefined) {
    if (typeof value.type !== 'string' || !accountTypes.includes(value.type as AccountType)) {
      throw new InputValidationError('Choose a valid account type.');
    }
    patch.type = value.type as AccountType;
  }
  if (Object.keys(patch).length === 0) {
    throw new InputValidationError('Provide at least one account field to update.');
  }
  return patch;
}

export function parseUpdateTransactionInput(input: unknown): UpdateTransactionInput {
  if (!input || typeof input !== 'object') {
    throw new InputValidationError('Transaction details are required.');
  }
  const value = input as Record<string, unknown>;
  const patch: UpdateTransactionInput = {};
  if (value.description !== undefined) {
    patch.description = text(value.description, 'Description', 120);
  }
  if (value.notes !== undefined) {
    if (typeof value.notes !== 'string') {
      throw new InputValidationError('Notes must be text.');
    }
    const notes = value.notes.trim();
    if (notes.length > maxTransactionNotesLength) {
      throw new InputValidationError(
        `Notes must be ${maxTransactionNotesLength} characters or fewer.`,
      );
    }
    patch.notes = notes;
  }
  if (value.transactionDate !== undefined) {
    patch.transactionDate = parseCalendarDate(value.transactionDate, 'transaction date');
  }
  if (value.categoryId !== undefined) {
    patch.categoryId = objectIdText(value.categoryId, 'category');
  }
  if (Object.keys(patch).length === 0) {
    throw new InputValidationError('Provide at least one transaction field to update.');
  }
  return patch;
}

function objectIdText(value: unknown, label: string): string {
  const result = text(value, label, 24);
  if (!/^[a-f\d]{24}$/i.test(result)) throw new InputValidationError(`Choose a valid ${label}.`);
  return result;
}

export function parseTransactionInput(input: unknown): CreateTransactionInput {
  if (!input || typeof input !== 'object') {
    throw new InputValidationError('Transaction details are required.');
  }
  const value = input as Record<string, unknown>;
  if (
    typeof value.type !== 'string' ||
    !manualTransactionTypes.includes(value.type as ManualTransactionType)
  ) {
    throw new InputValidationError('Choose income, expense, or transfer.');
  }
  const type = value.type as ManualTransactionType;
  const accountId = objectIdText(value.accountId, 'account');
  let destinationAccountId: string | undefined;
  let categoryId: string | undefined;
  if (type === 'transfer') {
    destinationAccountId = objectIdText(value.destinationAccountId, 'destination account');
    if (destinationAccountId === accountId) {
      throw new InputValidationError('Choose two different accounts for a transfer.');
    }
  } else {
    categoryId = objectIdText(value.categoryId, 'category');
  }
  const amount = text(value.amount, 'Amount', 20);
  const description = text(value.description, 'Description', 120);
  const notes = typeof value.notes === 'string' ? value.notes.trim() : '';
  if (notes.length > maxTransactionNotesLength) {
    throw new InputValidationError(
      `Notes must be ${maxTransactionNotesLength} characters or fewer.`,
    );
  }
  if (
    typeof value.transactionDate !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(value.transactionDate)
  ) {
    throw new InputValidationError('Choose a valid transaction date.');
  }
  const transactionDate = new Date(`${value.transactionDate}T00:00:00.000Z`);
  if (
    Number.isNaN(transactionDate.getTime()) ||
    transactionDate.toISOString().slice(0, 10) !== value.transactionDate
  ) {
    throw new InputValidationError('Choose a valid transaction date.');
  }
  return {
    type,
    accountId,
    ...(destinationAccountId ? { destinationAccountId } : {}),
    ...(categoryId ? { categoryId } : {}),
    amount,
    description,
    notes,
    transactionDate,
  };
}

export function parseRefundInput(input: unknown): CreateRefundInput {
  if (!input || typeof input !== 'object') {
    throw new InputValidationError('Refund details are required.');
  }
  const value = input as Record<string, unknown>;
  const amount = text(value.amount, 'Amount', 20);
  const accountId = objectIdText(value.accountId, 'account');
  const description = text(value.description, 'Description', 120);
  const notes = typeof value.notes === 'string' ? value.notes.trim() : '';
  if (notes.length > maxTransactionNotesLength) {
    throw new InputValidationError(
      `Notes must be ${maxTransactionNotesLength} characters or fewer.`,
    );
  }
  if (
    typeof value.transactionDate !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(value.transactionDate)
  ) {
    throw new InputValidationError('Choose a valid refund date.');
  }
  const transactionDate = new Date(`${value.transactionDate}T00:00:00.000Z`);
  if (
    Number.isNaN(transactionDate.getTime()) ||
    transactionDate.toISOString().slice(0, 10) !== value.transactionDate
  ) {
    throw new InputValidationError('Choose a valid refund date.');
  }
  return { accountId, amount, description, notes, transactionDate };
}

export function parseRecurringScheduleInput(input: unknown): CreateRecurringScheduleInput {
  if (!input || typeof input !== 'object') {
    throw new InputValidationError('Recurring payment details are required.');
  }
  const value = input as Record<string, unknown>;
  const name = text(value.name, 'Name', 80);
  const amount = text(value.amount, 'Amount', 20);
  const accountId = objectIdText(value.accountId, 'account');
  const categoryId = objectIdText(value.categoryId, 'category');
  if (
    typeof value.type !== 'string' ||
    !recurringTypes.includes(value.type as (typeof recurringTypes)[number])
  ) {
    throw new InputValidationError('Choose income or expense.');
  }
  if (
    typeof value.cadence !== 'string' ||
    !recurringCadences.includes(value.cadence as (typeof recurringCadences)[number])
  ) {
    throw new InputValidationError('Choose a valid schedule frequency.');
  }
  if (typeof value.startDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value.startDate)) {
    throw new InputValidationError('Choose a valid start date.');
  }
  const startDate = new Date(`${value.startDate}T00:00:00.000Z`);
  if (
    Number.isNaN(startDate.getTime()) ||
    startDate.toISOString().slice(0, 10) !== value.startDate
  ) {
    throw new InputValidationError('Choose a valid start date.');
  }
  return {
    name,
    type: value.type as CreateRecurringScheduleInput['type'],
    accountId,
    categoryId,
    amount,
    cadence: value.cadence as CreateRecurringScheduleInput['cadence'],
    startDate,
  };
}

export function parseRecurringPaymentInput(input: unknown): {
  transactionDate: Date;
  dueDate: Date;
} {
  if (!input || typeof input !== 'object') {
    throw new InputValidationError('Payment details are required.');
  }
  const value = input as Record<string, unknown>;
  function calendarDate(field: unknown, label: string): Date {
    if (typeof field !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(field)) {
      throw new InputValidationError(`Choose a valid ${label}.`);
    }
    const date = new Date(`${field}T00:00:00.000Z`);
    if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== field) {
      throw new InputValidationError(`Choose a valid ${label}.`);
    }
    return date;
  }
  return {
    transactionDate: calendarDate(value.transactionDate, 'payment date'),
    dueDate: calendarDate(value.dueDate, 'scheduled due date'),
  };
}

function filterDate(value: string | null, label: string): Date | undefined {
  if (!value) return undefined;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new InputValidationError(`Enter a valid ${label} date.`);
  }
  const date = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw new InputValidationError(`Enter a valid ${label} date.`);
  }
  return date;
}

export function parseTransactionFilters(params: URLSearchParams): TransactionFilters {
  const typeParam = params.get('type');
  if (typeParam && !transactionTypes.includes(typeParam as TransactionType)) {
    throw new InputValidationError('Choose income, expense, transfer, refund, or loan payment.');
  }
  const accountParam = params.get('accountId');
  const categoryParam = params.get('categoryId');
  const accountId = accountParam ? objectIdText(accountParam, 'account') : undefined;
  const categoryId = categoryParam ? objectIdText(categoryParam, 'category') : undefined;
  const query = params.get('q')?.trim();
  if (query && query.length > 80)
    throw new InputValidationError('Search is limited to 80 characters.');
  const from = filterDate(params.get('from'), 'start');
  const toDate = filterDate(params.get('to'), 'end');
  if (from && toDate && toDate < from) {
    throw new InputValidationError('End date must be on or after the start date.');
  }
  const pageParam = params.get('page');
  const page = pageParam ? Number(pageParam) : 1;
  if (!Number.isInteger(page) || page < 1 || page > 100_000) {
    throw new InputValidationError('Choose a valid transaction page.');
  }
  return {
    ...(query ? { query } : {}),
    ...(typeParam ? { type: typeParam as TransactionType } : {}),
    ...(accountId ? { accountId } : {}),
    ...(categoryId ? { categoryId } : {}),
    ...(from ? { from } : {}),
    ...(toDate ? { to: new Date(toDate.getTime() + 86_400_000) } : {}),
    page,
    pageSize: 25,
  };
}

export function parseObjectJson(raw: string): unknown {
  if (raw.length > 16_384) {
    throw new InputValidationError('Request body is too large.');
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new InputValidationError('Request body must be a JSON object.');
    }
    return parsed;
  } catch (error) {
    if (error instanceof InputValidationError) throw error;
    throw new InputValidationError('Request body must be valid JSON.');
  }
}
