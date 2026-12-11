import { describe, expect, it } from 'vitest';
import { InputValidationError } from './validation';
import { parseReportPeriod } from './reports';

describe('report period validation', () => {
  it('defaults to the current month and accepts supported periods', () => {
    expect(parseReportPeriod(null)).toBe('this-month');
    expect(parseReportPeriod('last-3-months')).toBe('last-3-months');
    expect(parseReportPeriod('last-12-months')).toBe('last-12-months');
    expect(parseReportPeriod('year-to-date')).toBe('year-to-date');
  });

  it('rejects unbounded or malformed report periods', () => {
    expect(() => parseReportPeriod('all-time')).toThrow(InputValidationError);
  });
});
