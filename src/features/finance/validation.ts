import {
  accountTypes,
  categoryIconNames,
  categoryTypes,
  incomeDeductionKinds,
  incomeDeductionPayers,
  type AccountType,
  type CategoryType,
  type CreateAccountInput,
  type CreateBudgetInput,
  type CreateCategoryInput,
  type CreateMerchantInput,
  type CreatePaycheckTemplateInput,
  type CreateRefundInput,
  type CreateRecurringScheduleInput,
  type CreateTransactionInput,
  type CsvImportRowInput,
  type IncomeDeductionInput,
  type IncomeDeductionKind,
  type IncomeDeductionPayer,
  manualTransactionTypes,
  paymentMethods,
  recurringCadences,
  recurringTypes,
  transactionFlags,
  transactionTypes,
  loanInterestMethods,
  loanTypes,
  type CreateLoanInput,
  type CreateLoanPaymentInput,
  type LoanInterestMethod,
  type LoanType,
  type ManualTransactionType,
  type NewGiftCardInput,
  type PaymentMethod,
  type TransactionFilters,
  type TransactionFlag,
  type TransactionSplitInput,
  type TransactionType,
  type UpdateAccountInput,
  type UpdateMerchantInput,
  type UpdateTransactionInput,
  type UpsertMonthReconciliationInput,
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

function parseOptionalDayOfMonth(value: unknown, label: string): number | null {
  if (value === undefined || value === null || value === '') return null;
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > 31) {
    throw new InputValidationError(`${label} must be a day between 1 and 31.`);
  }
  return parsed;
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

  let openingBalanceDate: Date | null = null;
  if (typeof value.openingBalanceDate === 'string' && value.openingBalanceDate.trim()) {
    openingBalanceDate = parseCalendarDate(
      value.openingBalanceDate.trim(),
      'starting balance date',
    );
  }

  let expectedClosingMinorUnits: number | null = null;
  if (value.expectedClosingMinorUnits !== undefined && value.expectedClosingMinorUnits !== null) {
    if (
      typeof value.expectedClosingMinorUnits !== 'number' ||
      !Number.isSafeInteger(value.expectedClosingMinorUnits)
    ) {
      throw new InputValidationError('Latest / ending balance must be a valid amount.');
    }
    if (Math.abs(value.expectedClosingMinorUnits) > Number.MAX_SAFE_INTEGER / scale) {
      throw new InputValidationError('Latest / ending balance is too large.');
    }
    expectedClosingMinorUnits =
      value.type === 'credit-card'
        ? -Math.abs(value.expectedClosingMinorUnits)
        : value.expectedClosingMinorUnits;
  }

  let creditLimitMinorUnits: number | null = null;
  let statementClosingDay: number | null = null;
  let paymentDueDay: number | null = null;
  if (value.type === 'credit-card') {
    if (typeof value.creditLimit === 'string' && value.creditLimit.trim()) {
      creditLimitMinorUnits = parsePositiveMoneyInput(value.creditLimit, currency);
    } else if (
      typeof value.creditLimitMinorUnits === 'number' &&
      Number.isSafeInteger(value.creditLimitMinorUnits) &&
      value.creditLimitMinorUnits > 0
    ) {
      creditLimitMinorUnits = value.creditLimitMinorUnits;
    }
    statementClosingDay = parseOptionalDayOfMonth(
      value.statementClosingDay,
      'Statement closing day',
    );
    paymentDueDay = parseOptionalDayOfMonth(value.paymentDueDay, 'Payment due day');
  }

  return {
    name,
    institution,
    type: value.type as AccountType,
    currency,
    openingBalanceMinorUnits: signedBalance,
    openingBalanceDate,
    expectedClosingMinorUnits,
    creditLimitMinorUnits,
    statementClosingDay,
    paymentDueDay,
  };
}

const safeIcons = new Set<string>(categoryIconNames);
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

export function parseMerchantInput(input: unknown): CreateMerchantInput {
  if (!input || typeof input !== 'object') {
    throw new InputValidationError('Merchant details are required.');
  }
  const value = input as Record<string, unknown>;
  const name = text(value.name, 'Merchant name', 80);
  return { name };
}

export function parseUpdateMerchantInput(input: unknown): UpdateMerchantInput {
  if (!input || typeof input !== 'object') {
    throw new InputValidationError('Merchant details are required.');
  }
  const value = input as Record<string, unknown>;
  const patch: UpdateMerchantInput = {};
  if (value.name !== undefined) {
    patch.name = text(value.name, 'Merchant name', 80);
  }
  if (Object.keys(patch).length === 0) {
    throw new InputValidationError('Provide at least one merchant field to update.');
  }
  return patch;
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

function parseDateWithOptionalTime(dateValue: unknown, timeValue: unknown, label: string): Date {
  if (typeof dateValue !== 'string') {
    throw new InputValidationError(`Choose a valid ${label}.`);
  }
  const trimmedDate = dateValue.trim();
  const dateTimeMatch = trimmedDate.match(
    /^(\d{4}-\d{2}-\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?Z?$/,
  );
  if (dateTimeMatch) {
    const [, ymd, hh, mm, ss = '00'] = dateTimeMatch;
    parseCalendarDate(ymd, label);
    const h = Number(hh);
    const m = Number(mm);
    const s = Number(ss);
    if (h > 23 || m > 59 || s > 59) {
      throw new InputValidationError(`Choose a valid ${label} time.`);
    }
    return new Date(`${ymd}T${hh}:${mm}:${ss}.000Z`);
  }

  const baseDate = parseCalendarDate(trimmedDate, label);
  if (typeof timeValue === 'string' && timeValue.trim()) {
    const timeMatch = timeValue.trim().match(/^(\d{2}):(\d{2})(?::(\d{2}))?$/);
    if (!timeMatch) {
      throw new InputValidationError(`Choose a valid ${label} time (HH:MM).`);
    }
    const [, hh, mm, ss = '00'] = timeMatch;
    const h = Number(hh);
    const m = Number(mm);
    const s = Number(ss);
    if (h > 23 || m > 59 || s > 59) {
      throw new InputValidationError(`Choose a valid ${label} time (HH:MM).`);
    }
    return new Date(`${trimmedDate}T${hh}:${mm}:${ss}.000Z`);
  }
  return baseDate;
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
  if (value.openingBalanceMinorUnits !== undefined) {
    if (
      typeof value.openingBalanceMinorUnits !== 'number' ||
      !Number.isSafeInteger(value.openingBalanceMinorUnits)
    ) {
      throw new InputValidationError('Starting balance must be a valid amount.');
    }
    patch.openingBalanceMinorUnits = value.openingBalanceMinorUnits;
  }
  if (value.openingBalanceDate !== undefined) {
    if (
      value.openingBalanceDate === null ||
      (typeof value.openingBalanceDate === 'string' && !value.openingBalanceDate.trim())
    ) {
      patch.openingBalanceDate = null;
    } else if (typeof value.openingBalanceDate === 'string') {
      patch.openingBalanceDate = parseCalendarDate(
        value.openingBalanceDate.trim(),
        'starting balance date',
      );
    } else {
      throw new InputValidationError('Choose a valid starting balance date.');
    }
  }
  if (value.creditLimitMinorUnits !== undefined) {
    if (value.creditLimitMinorUnits === null) {
      patch.creditLimitMinorUnits = null;
    } else if (
      typeof value.creditLimitMinorUnits === 'number' &&
      Number.isSafeInteger(value.creditLimitMinorUnits) &&
      value.creditLimitMinorUnits > 0
    ) {
      patch.creditLimitMinorUnits = value.creditLimitMinorUnits;
    } else {
      throw new InputValidationError('Credit limit must be a positive amount.');
    }
  }
  if (value.statementClosingDay !== undefined) {
    patch.statementClosingDay = parseOptionalDayOfMonth(
      value.statementClosingDay,
      'Statement closing day',
    );
  }
  if (value.paymentDueDay !== undefined) {
    patch.paymentDueDay = parseOptionalDayOfMonth(value.paymentDueDay, 'Payment due day');
  }
  if (Object.keys(patch).length === 0) {
    throw new InputValidationError('Provide at least one account field to update.');
  }
  return patch;
}

function parseTransactionFlag(value: unknown): TransactionFlag | null {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string' || !transactionFlags.includes(value as TransactionFlag)) {
    throw new InputValidationError('Choose a valid transaction flag.');
  }
  return value as TransactionFlag;
}

function parsePaymentMethod(value: unknown): PaymentMethod | null {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string' || !paymentMethods.includes(value as PaymentMethod)) {
    throw new InputValidationError('Choose a valid payment method.');
  }
  return value as PaymentMethod;
}

function parseTransactionTags(value: unknown): string[] {
  if (value === undefined || value === null) return [];
  const rawList =
    typeof value === 'string' ? value.split(',') : Array.isArray(value) ? value : null;
  if (!rawList) {
    throw new InputValidationError('Tags must be a list of short labels.');
  }
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of rawList) {
    if (typeof item !== 'string') continue;
    const cleaned = item.trim().replace(/^#+/, '').slice(0, 32);
    if (!cleaned) continue;
    const key = normalizeName(cleaned);
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(cleaned);
    if (result.length >= 10) break;
  }
  return result;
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
  if (value.flag !== undefined) {
    patch.flag = parseTransactionFlag(value.flag);
  }
  if (value.tags !== undefined) {
    patch.tags = parseTransactionTags(value.tags);
  }
  if (value.paymentMethod !== undefined) {
    patch.paymentMethod = parsePaymentMethod(value.paymentMethod);
  }
  if (value.transactionDate !== undefined) {
    patch.transactionDate = parseDateWithOptionalTime(
      value.transactionDate,
      value.transactionTime,
      'transaction date',
    );
  }
  if (value.categoryId !== undefined) {
    patch.categoryId = objectIdText(value.categoryId, 'category');
  }
  if (value.merchantId !== undefined) {
    patch.merchantId =
      value.merchantId === null || value.merchantId === ''
        ? null
        : objectIdText(value.merchantId, 'merchant');
  }
  if (value.merchantName !== undefined) {
    if (typeof value.merchantName !== 'string') {
      throw new InputValidationError('Merchant name must be text.');
    }
    const trimmed = value.merchantName.trim();
    if (trimmed.length > 80) {
      throw new InputValidationError('Merchant name must be 80 characters or fewer.');
    }
    patch.merchantName = trimmed;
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

function parseIncomeDeductions(raw: unknown): IncomeDeductionInput[] | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (!Array.isArray(raw)) {
    throw new InputValidationError('Income deductions must be a list.');
  }
  if (raw.length > 50) {
    throw new InputValidationError('You can attach up to 50 tax or benefit items per paycheck.');
  }
  const result: IncomeDeductionInput[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') {
      throw new InputValidationError('Each deduction item must be an object.');
    }
    const entry = item as Record<string, unknown>;
    const label = text(entry.label, 'Deduction label', 80);
    const kind =
      typeof entry.kind === 'string' &&
      incomeDeductionKinds.includes(entry.kind as IncomeDeductionKind)
        ? (entry.kind as IncomeDeductionKind)
        : null;
    if (!kind) {
      throw new InputValidationError('Choose tax, benefit, or other for each deduction.');
    }
    const payer =
      entry.payer === undefined
        ? 'employee'
        : typeof entry.payer === 'string' &&
            incomeDeductionPayers.includes(entry.payer as IncomeDeductionPayer)
          ? (entry.payer as IncomeDeductionPayer)
          : null;
    if (!payer) {
      throw new InputValidationError('Choose employee or employer as the payer.');
    }
    const amount = text(entry.amount, 'Deduction amount', 20);
    result.push({ label, kind, payer, amount });
  }
  return result.length > 0 ? result : undefined;
}

function parseTransactionSplits(raw: unknown): TransactionSplitInput[] | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (!Array.isArray(raw)) {
    throw new InputValidationError('Transaction splits must be a list.');
  }
  if (raw.length === 0) return undefined;
  if (raw.length < 2) {
    throw new InputValidationError('A split transaction needs at least two category lines.');
  }
  if (raw.length > 20) {
    throw new InputValidationError('A transaction can be split into at most 20 lines.');
  }
  return raw.map((item) => {
    if (!item || typeof item !== 'object') {
      throw new InputValidationError('Each split line must be an object.');
    }
    const entry = item as Record<string, unknown>;
    const categoryId = objectIdText(entry.categoryId, 'split category');
    const amount = text(entry.amount, 'Split amount', 20);
    const note = typeof entry.note === 'string' ? entry.note.trim().slice(0, 120) : undefined;
    return { categoryId, amount, ...(note ? { note } : {}) };
  });
}

export function parseBudgetInput(input: unknown): CreateBudgetInput {
  if (!input || typeof input !== 'object') {
    throw new InputValidationError('Budget details are required.');
  }
  const value = input as Record<string, unknown>;
  const categoryId = objectIdText(value.categoryId, 'category');
  const currency = typeof value.currency === 'string' ? value.currency.toUpperCase() : '';
  if (!supportedCurrencies.includes(currency as (typeof supportedCurrencies)[number])) {
    throw new InputValidationError('Choose a supported currency.');
  }
  const monthlyLimit = text(value.monthlyLimit, 'Monthly budget limit', 20);
  parsePositiveMoneyInput(monthlyLimit, currency);
  return { categoryId, currency, monthlyLimit };
}

export function parsePaycheckTemplateInput(input: unknown): CreatePaycheckTemplateInput {
  if (!input || typeof input !== 'object') {
    throw new InputValidationError('Paycheck template details are required.');
  }
  const value = input as Record<string, unknown>;
  const name = text(value.name, 'Template name', 80);
  const accountId = objectIdText(value.accountId, 'account');
  const categoryId = objectIdText(value.categoryId, 'category');
  const amount = text(value.amount, 'Net amount', 20);
  const description = text(value.description, 'Description', 120);
  const grossAmount =
    typeof value.grossAmount === 'string' && value.grossAmount.trim()
      ? text(value.grossAmount, 'Gross amount', 20)
      : undefined;
  const incomeDeductions = parseIncomeDeductions(value.incomeDeductions);
  return {
    name,
    accountId,
    categoryId,
    amount,
    ...(grossAmount ? { grossAmount } : {}),
    ...(incomeDeductions ? { incomeDeductions } : {}),
    description,
  };
}

export function parseMonthReconciliationInput(input: unknown): UpsertMonthReconciliationInput {
  if (!input || typeof input !== 'object') {
    throw new InputValidationError('Reconciliation details are required.');
  }
  const value = input as Record<string, unknown>;
  const accountId = objectIdText(value.accountId, 'account');
  if (typeof value.yearMonth !== 'string' || !/^\d{4}-\d{2}$/.test(value.yearMonth)) {
    throw new InputValidationError('Choose a valid month (YYYY-MM).');
  }
  const [year, month] = value.yearMonth.split('-').map(Number);
  if (year < 2000 || year > 2100 || month < 1 || month > 12) {
    throw new InputValidationError('Choose a valid month (YYYY-MM).');
  }
  const status = value.status === 'done' ? 'done' : value.status === 'open' ? 'open' : null;
  if (!status) {
    throw new InputValidationError('Choose open or done status.');
  }
  const expectedOpening =
    typeof value.expectedOpening === 'string' && value.expectedOpening.trim()
      ? value.expectedOpening.trim()
      : null;
  const expectedClosing =
    typeof value.expectedClosing === 'string' && value.expectedClosing.trim()
      ? value.expectedClosing.trim()
      : null;
  const anchorDateTime =
    typeof value.anchorDateTime === 'string' && value.anchorDateTime.trim()
      ? value.anchorDateTime.trim().slice(0, 40)
      : null;
  if (anchorDateTime) {
    const parsedAnchor = new Date(anchorDateTime);
    if (Number.isNaN(parsedAnchor.getTime())) {
      throw new InputValidationError('Choose a valid start date and time.');
    }
    const maxAllowedMs = Date.now() + 86_400_000;
    if (parsedAnchor.getTime() > maxAllowedMs) {
      throw new InputValidationError('Start date and time cannot be in the future.');
    }
  }
  const notes = typeof value.notes === 'string' ? value.notes.trim().slice(0, 500) : '';
  return {
    accountId,
    yearMonth: value.yearMonth,
    status,
    expectedOpening,
    expectedClosing,
    anchorDateTime,
    notes,
  };
}

export function parseVoidReason(input: unknown): string {
  if (!input || typeof input !== 'object') return '';
  const value = input as Record<string, unknown>;
  if (typeof value.reason !== 'string') return '';
  const trimmed = value.reason.trim();
  if (trimmed.length > 240) {
    throw new InputValidationError('Void reason must be 240 characters or fewer.');
  }
  return trimmed;
}

export function parseCsvImportInput(input: unknown): CsvImportRowInput[] {
  if (!input || typeof input !== 'object') {
    throw new InputValidationError('Import payload is required.');
  }
  const value = input as Record<string, unknown>;
  if (!Array.isArray(value.rows) || value.rows.length === 0) {
    throw new InputValidationError('Provide at least one row to import.');
  }
  if (value.rows.length > 500) {
    throw new InputValidationError('You can import up to 500 rows at a time.');
  }
  return value.rows.map((rawRow, idx) => {
    if (!rawRow || typeof rawRow !== 'object') {
      throw new InputValidationError(`Row ${idx + 1} is invalid.`);
    }
    const row = rawRow as Record<string, unknown>;
    const type = row.type === 'income' || row.type === 'expense' ? row.type : null;
    if (!type) throw new InputValidationError(`Row ${idx + 1}: choose income or expense.`);
    const accountId = objectIdText(row.accountId, `row ${idx + 1} account`);
    const categoryId = objectIdText(row.categoryId, `row ${idx + 1} category`);
    const amount = text(row.amount, `Row ${idx + 1} amount`, 20);
    const description = text(row.description, `Row ${idx + 1} description`, 120);
    const merchantName =
      typeof row.merchantName === 'string' && row.merchantName.trim()
        ? row.merchantName.trim().slice(0, 80)
        : undefined;
    const notes = typeof row.notes === 'string' ? row.notes.trim().slice(0, 4000) : undefined;
    const flag = row.flag !== undefined ? parseTransactionFlag(row.flag) : null;
    const tags = row.tags !== undefined ? parseTransactionTags(row.tags) : [];
    const paymentMethod =
      row.paymentMethod !== undefined ? parsePaymentMethod(row.paymentMethod) : null;
    const transactionDate = parseDateWithOptionalTime(
      row.transactionDate,
      row.transactionTime,
      `row ${idx + 1} date`,
    );
    return {
      type,
      accountId,
      categoryId,
      ...(merchantName ? { merchantName } : {}),
      amount,
      description,
      ...(notes ? { notes } : {}),
      ...(flag ? { flag } : {}),
      ...(tags.length > 0 ? { tags } : {}),
      ...(paymentMethod ? { paymentMethod } : {}),
      transactionDate,
    };
  });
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
    throw new InputValidationError('Choose income, expense, transfer, or card payment.');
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
  } else if (type !== 'card-payment') {
    categoryId = objectIdText(value.categoryId, 'category');
  }
  const merchantId =
    type === 'expense' && typeof value.merchantId === 'string' && value.merchantId.trim()
      ? objectIdText(value.merchantId, 'merchant')
      : undefined;
  let merchantName: string | undefined;
  if (type === 'expense' && typeof value.merchantName === 'string' && value.merchantName.trim()) {
    const trimmedMerchant = value.merchantName.trim();
    if (trimmedMerchant.length > 80) {
      throw new InputValidationError('Merchant name must be 80 characters or fewer.');
    }
    merchantName = trimmedMerchant;
  }
  const splits = type === 'expense' ? parseTransactionSplits(value.splits) : undefined;
  const grossAmount =
    type === 'income' && typeof value.grossAmount === 'string' && value.grossAmount.trim()
      ? text(value.grossAmount, 'Gross amount', 20)
      : undefined;
  const incomeDeductions =
    type === 'income' ? parseIncomeDeductions(value.incomeDeductions) : undefined;
  const amount = text(value.amount, 'Amount', 20);
  const description = text(value.description, 'Description', 120);
  const notes = typeof value.notes === 'string' ? value.notes.trim() : '';
  const flag = value.flag !== undefined ? parseTransactionFlag(value.flag) : null;
  const tags = value.tags !== undefined ? parseTransactionTags(value.tags) : [];
  const paymentMethod =
    value.paymentMethod !== undefined ? parsePaymentMethod(value.paymentMethod) : null;
  if (notes.length > maxTransactionNotesLength) {
    throw new InputValidationError(
      `Notes must be ${maxTransactionNotesLength} characters or fewer.`,
    );
  }
  const transactionDate = parseDateWithOptionalTime(
    value.transactionDate,
    value.transactionTime,
    'transaction date',
  );
  return {
    type,
    accountId,
    ...(destinationAccountId ? { destinationAccountId } : {}),
    ...(categoryId ? { categoryId } : {}),
    ...(merchantId ? { merchantId } : {}),
    ...(merchantName ? { merchantName } : {}),
    ...(splits ? { splits } : {}),
    amount,
    ...(grossAmount ? { grossAmount } : {}),
    ...(incomeDeductions ? { incomeDeductions } : {}),
    description,
    notes,
    ...(flag ? { flag } : {}),
    ...(tags.length > 0 ? { tags } : {}),
    ...(paymentMethod ? { paymentMethod } : {}),
    transactionDate,
  };
}

export function parseRefundInput(input: unknown): CreateRefundInput {
  if (!input || typeof input !== 'object') {
    throw new InputValidationError('Refund details are required.');
  }
  const value = input as Record<string, unknown>;
  const amount = text(value.amount, 'Amount', 20);
  let accountId: string | undefined;
  let newGiftCard: NewGiftCardInput | undefined;
  if (value.newGiftCard && typeof value.newGiftCard === 'object') {
    const gc = value.newGiftCard as Record<string, unknown>;
    const name = text(gc.name, 'Gift card name', 80);
    const institution =
      typeof gc.institution === 'string' ? gc.institution.trim().slice(0, 80) : '';
    newGiftCard = { name, institution };
  } else {
    accountId = objectIdText(value.accountId, 'account');
  }
  const description = text(value.description, 'Description', 120);
  const notes = typeof value.notes === 'string' ? value.notes.trim() : '';
  const flag = value.flag !== undefined ? parseTransactionFlag(value.flag) : null;
  const tags = value.tags !== undefined ? parseTransactionTags(value.tags) : [];
  if (notes.length > maxTransactionNotesLength) {
    throw new InputValidationError(
      `Notes must be ${maxTransactionNotesLength} characters or fewer.`,
    );
  }
  const transactionDate = parseDateWithOptionalTime(
    value.transactionDate,
    value.transactionTime,
    'refund date',
  );
  return {
    ...(accountId ? { accountId } : {}),
    ...(newGiftCard ? { newGiftCard } : {}),
    amount,
    description,
    notes,
    ...(flag ? { flag } : {}),
    ...(tags.length > 0 ? { tags } : {}),
    transactionDate,
  };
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
  const autoPost = value.autoPost === true;
  return {
    name,
    type: value.type as CreateRecurringScheduleInput['type'],
    accountId,
    categoryId,
    amount,
    cadence: value.cadence as CreateRecurringScheduleInput['cadence'],
    startDate,
    autoPost,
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
  const merchantParam = params.get('merchantId');
  const flagParam = params.get('flag');
  if (flagParam && !transactionFlags.includes(flagParam as TransactionFlag)) {
    throw new InputValidationError('Choose a valid transaction flag.');
  }
  const tagParam = params.get('tag')?.trim().slice(0, 32);
  const paymentMethodParam = params.get('paymentMethod');
  if (paymentMethodParam && !paymentMethods.includes(paymentMethodParam as PaymentMethod)) {
    throw new InputValidationError('Choose a valid payment method.');
  }
  const accountId = accountParam ? objectIdText(accountParam, 'account') : undefined;
  const categoryId = categoryParam ? objectIdText(categoryParam, 'category') : undefined;
  const merchantId = merchantParam ? objectIdText(merchantParam, 'merchant') : undefined;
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
  const includeVoidedParam = params.get('includeVoided');
  const includeVoided =
    includeVoidedParam === 'false' ? false : includeVoidedParam === 'true' ? true : undefined;
  return {
    ...(query ? { query } : {}),
    ...(typeParam ? { type: typeParam as TransactionType } : {}),
    ...(accountId ? { accountId } : {}),
    ...(categoryId ? { categoryId } : {}),
    ...(merchantId ? { merchantId } : {}),
    ...(flagParam ? { flag: flagParam as TransactionFlag } : {}),
    ...(tagParam ? { tag: tagParam } : {}),
    ...(paymentMethodParam ? { paymentMethod: paymentMethodParam as PaymentMethod } : {}),
    ...(from ? { from } : {}),
    ...(toDate ? { to: new Date(toDate.getTime() + 86_400_000) } : {}),
    ...(includeVoided !== undefined ? { includeVoided } : {}),
    page,
    pageSize: 25,
  };
}

export function parseObjectJson(raw: string, maxBytes = 16_384): unknown {
  if (raw.length > maxBytes) {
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
