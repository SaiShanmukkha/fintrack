import { describe, expect, it } from 'vitest';
import { InputValidationError } from './validation';
import { parseReportGranularity, parseReportPeriod, parseReportQuery } from './reports';

describe('report query validation', () => {
  it('defaults to the current month and accepts supported periods', () => {
    expect(parseReportPeriod(null)).toBe('this-month');
    expect(parseReportPeriod('last-3-months')).toBe('last-3-months');
    expect(parseReportPeriod('last-6-months')).toBe('last-6-months');
    expect(parseReportPeriod('last-12-months')).toBe('last-12-months');
    expect(parseReportPeriod('year-to-date')).toBe('year-to-date');
    expect(parseReportPeriod('custom')).toBe('custom');
  });

  it('rejects unbounded or malformed report periods and granularities', () => {
    expect(() => parseReportPeriod('all-time')).toThrow(InputValidationError);
    expect(parseReportGranularity(null)).toBeUndefined();
    expect(parseReportGranularity('daily')).toBe('daily');
    expect(parseReportGranularity('weekly')).toBe('weekly');
    expect(parseReportGranularity('monthly')).toBe('monthly');
    expect(() => parseReportGranularity('hourly')).toThrow(InputValidationError);
  });

  it('parses multi-source filters, custom ranges, and rejects invalid inputs', () => {
    const query = parseReportQuery(
      new URLSearchParams(
        'period=custom&from=2026-01-01&to=2026-03-31&granularity=weekly&accountIds=64f000000000000000000001,64f000000000000000000002&categoryIds=64f000000000000000000003&types=income,expense&includeArchived=true',
      ),
    );
    expect(query).toMatchObject({
      period: 'custom',
      granularity: 'weekly',
      accountIds: ['64f000000000000000000001', '64f000000000000000000002'],
      categoryIds: ['64f000000000000000000003'],
      types: ['income', 'expense'],
      includeArchived: true,
    });

    expect(() => parseReportQuery(new URLSearchParams('period=custom&from=2026-01-01'))).toThrow(
      'requires both start and end dates',
    );
    expect(() =>
      parseReportQuery(new URLSearchParams('period=custom&from=2026-04-01&to=2026-03-01')),
    ).toThrow('End date must be on or after');
    expect(() =>
      parseReportQuery(new URLSearchParams('period=custom&from=2020-01-01&to=2026-01-01')),
    ).toThrow('cannot exceed 2 years');
    expect(() => parseReportQuery(new URLSearchParams('accountIds=not-an-id'))).toThrow(
      'Choose valid accounts.',
    );
    expect(() => parseReportQuery(new URLSearchParams('types=transfer'))).toThrow(
      'Choose income, expense, refund, or loan-payment',
    );
  });
});
