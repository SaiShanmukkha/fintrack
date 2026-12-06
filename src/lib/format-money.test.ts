import { describe, expect, it } from 'vitest';
import { formatMoney } from './format-money';

describe('formatMoney', () => {
  it('formats minor units using the currency fraction digits', () => {
    expect(formatMoney(123456, 'USD')).toBe('$1,234.56');
  });

  it('supports currencies without fractional minor units', () => {
    expect(formatMoney(1234, 'JPY')).toBe('\u00a51,234');
  });

  it('formats the largest safe minor-unit value without losing a cent', () => {
    expect(formatMoney(Number.MAX_SAFE_INTEGER, 'USD')).toBe('$90,071,992,547,409.91');
  });

  it('preserves a negative sign when the whole currency unit is zero', () => {
    expect(formatMoney(-1, 'USD')).toBe('-$0.01');
  });

  it('formats a positive amount smaller than one whole unit', () => {
    expect(formatMoney(1, 'USD')).toBe('$0.01');
  });

  it('formats negative values with locale-specific separators', () => {
    expect(formatMoney(-12345, 'EUR', 'de-DE')).toBe('-123,45\u00a0€');
  });

  it('rejects values that cannot be represented exactly as safe integers', () => {
    expect(() => formatMoney(Number.MAX_SAFE_INTEGER + 1, 'USD')).toThrow(RangeError);
  });
});
