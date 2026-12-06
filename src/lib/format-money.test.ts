import { describe, expect, it } from 'vitest';
import { formatMoney } from './format-money';

describe('formatMoney', () => {
  it('formats minor units using the currency fraction digits', () => {
    expect(formatMoney(123456, 'USD')).toBe('$1,234.56');
  });

  it('supports currencies without fractional minor units', () => {
    expect(formatMoney(1234, 'JPY')).toBe('¥1,234');
  });

  it('rejects values that cannot be represented exactly as safe integers', () => {
    expect(() => formatMoney(Number.MAX_SAFE_INTEGER + 1, 'USD')).toThrow(RangeError);
  });
});
