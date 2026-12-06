import { describe, expect, it } from 'vitest';
import { nextOccurrenceDate } from './recurrence';

describe('recurring date calculation', () => {
  it('advances weekly and biweekly dates in UTC', () => {
    expect(nextOccurrenceDate(new Date('2026-01-02T00:00:00.000Z'), 'weekly').toISOString()).toBe(
      '2026-01-09T00:00:00.000Z',
    );
    expect(nextOccurrenceDate(new Date('2026-01-02T00:00:00.000Z'), 'biweekly').toISOString()).toBe(
      '2026-01-16T00:00:00.000Z',
    );
  });

  it('keeps month-end schedules anchored after a short month', () => {
    const february = nextOccurrenceDate(new Date('2026-01-31T00:00:00.000Z'), 'monthly', 31);
    expect(february.toISOString()).toBe('2026-02-28T00:00:00.000Z');
    expect(nextOccurrenceDate(february, 'monthly', 31).toISOString()).toBe(
      '2026-03-31T00:00:00.000Z',
    );
  });

  it('preserves the anchored month for quarterly and yearly schedules', () => {
    expect(
      nextOccurrenceDate(new Date('2026-01-31T00:00:00.000Z'), 'quarterly', 31).toISOString(),
    ).toBe('2026-04-30T00:00:00.000Z');
    expect(
      nextOccurrenceDate(new Date('2024-02-29T00:00:00.000Z'), 'yearly', 29, 1).toISOString(),
    ).toBe('2025-02-28T00:00:00.000Z');
  });
});
