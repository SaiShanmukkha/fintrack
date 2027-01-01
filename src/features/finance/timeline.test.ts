import { describe, expect, it } from 'vitest';
import { buildAccountTimeline } from './timeline';
import type { AccountRecord } from './types';

const sampleAccount: AccountRecord = {
  id: '64f000000000000000000001',
  name: 'Primary Checking',
  institution: 'Chase',
  type: 'checking',
  currency: 'USD',
  openingBalanceMinorUnits: 500_000,
  currentBalanceMinorUnits: 540_000,
  creditLimitMinorUnits: null,
  statementClosingDay: null,
  paymentDueDay: null,
  archived: false,
  recycledAt: null,
  transactionCount: 4,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-31T00:00:00.000Z',
  schemaVersion: 1,
};

describe('account timeline and out-of-order backfill reconciliation', () => {
  it('supports starting in Dec 2026, backfilling Nov & Aug, and flagging Sep & Oct as missing + gaps', () => {
    const report = buildAccountTimeline(
      sampleAccount,
      [
        {
          yearMonth: '2026-08',
          inflowMinorUnits: 200_000,
          outflowMinorUnits: 150_000,
          transactionCount: 3,
        },
        {
          yearMonth: '2026-11',
          inflowMinorUnits: 300_000,
          outflowMinorUnits: 260_000,
          transactionCount: 5,
        },
        {
          yearMonth: '2026-12',
          inflowMinorUnits: 300_000,
          outflowMinorUnits: 260_000,
          transactionCount: 4,
        },
      ],
      [
        {
          yearMonth: '2026-08',
          status: 'done',
          expectedOpeningMinorUnits: 300_000,
          expectedClosingMinorUnits: 350_000,
          anchorDateTime: '2026-08-01T00:00',
          notes: 'Aug statement',
          markedDoneAt: '2026-12-31T00:00:00.000Z',
        },
        {
          yearMonth: '2026-12',
          status: 'done',
          expectedOpeningMinorUnits: 500_000,
          expectedClosingMinorUnits: 540_000,
          anchorDateTime: '2026-12-01T00:00',
          notes: 'Dec statement',
          markedDoneAt: '2026-12-31T00:00:00.000Z',
        },
      ],
      '2026-12',
    );

    expect(report.months.map((m) => m.yearMonth)).toEqual([
      '2026-12',
      '2026-11',
      '2026-10',
      '2026-09',
      '2026-08',
    ]);

    const aug = report.months.find((m) => m.yearMonth === '2026-08')!;
    const sep = report.months.find((m) => m.yearMonth === '2026-09')!;
    const oct = report.months.find((m) => m.yearMonth === '2026-10')!;
    const dec = report.months.find((m) => m.yearMonth === '2026-12')!;

    expect(aug.alignmentState).toBe('aligned');
    // Sep & Oct have 0 transactions; because balances haven't been reconciled yet and Dec has an opening gap,
    // Dec flags the exact +110_000 discrepancy while 0-transaction months aren't falsely marked as errors.
    expect(sep.transactionCount).toBe(0);
    expect(oct.transactionCount).toBe(0);
    expect(dec.openingGapMinorUnits).toBe(110_000);
    expect(dec.alignmentState).toBe('gap');
    expect(report.summary.gapMonths).toBe(1);
    expect(report.summary.totalAbsGapMinorUnits).toBe(110_000);
  });

  it('treats a zero-transaction month as valid when its carried balance matches the next month', () => {
    const report = buildAccountTimeline(
      sampleAccount,
      [
        {
          yearMonth: '2026-10',
          inflowMinorUnits: 100_000,
          outflowMinorUnits: 50_000,
          transactionCount: 2,
        },
        // 2026-11 has zero transactions — balance carries forward unchanged at 350_000
        {
          yearMonth: '2026-12',
          inflowMinorUnits: 20_000,
          outflowMinorUnits: 10_000,
          transactionCount: 1,
        },
      ],
      [
        {
          yearMonth: '2026-10',
          status: 'done',
          expectedOpeningMinorUnits: 300_000,
          expectedClosingMinorUnits: 350_000,
          anchorDateTime: null,
          notes: '',
          markedDoneAt: '2026-12-31T00:00:00.000Z',
        },
        {
          yearMonth: '2026-12',
          status: 'done',
          expectedOpeningMinorUnits: 350_000,
          expectedClosingMinorUnits: 360_000,
          anchorDateTime: null,
          notes: '',
          markedDoneAt: '2026-12-31T00:00:00.000Z',
        },
      ],
      '2026-12',
    );

    const nov = report.months.find((m) => m.yearMonth === '2026-11')!;
    const dec = report.months.find((m) => m.yearMonth === '2026-12')!;
    expect(nov.transactionCount).toBe(0);
    expect(nov.matchesNextMonth).toBe(true);
    expect(nov.alignmentState).not.toBe('missing');
    expect(nov.alignmentState).not.toBe('gap');
    expect(dec.openingGapMinorUnits).toBe(0);
    expect(dec.alignmentState).toBe('aligned');
    expect(report.summary.gapMonths).toBe(0);
  });

  it('treats a zero-transaction month as valid when its carried balance matches the next month', () => {
    const report = buildAccountTimeline(
      sampleAccount,
      [
        {
          yearMonth: '2026-10',
          inflowMinorUnits: 100_000,
          outflowMinorUnits: 50_000,
          transactionCount: 2,
        },
        // 2026-11 has zero transactions — balance carries forward unchanged at 350_000
        {
          yearMonth: '2026-12',
          inflowMinorUnits: 20_000,
          outflowMinorUnits: 10_000,
          transactionCount: 1,
        },
      ],
      [
        {
          yearMonth: '2026-10',
          status: 'done',
          expectedOpeningMinorUnits: 300_000,
          expectedClosingMinorUnits: 350_000,
          anchorDateTime: null,
          notes: '',
          markedDoneAt: '2026-12-31T00:00:00.000Z',
        },
        {
          yearMonth: '2026-12',
          status: 'done',
          expectedOpeningMinorUnits: 350_000,
          expectedClosingMinorUnits: 360_000,
          anchorDateTime: null,
          notes: '',
          markedDoneAt: '2026-12-31T00:00:00.000Z',
        },
      ],
      '2026-12',
    );

    const nov = report.months.find((m) => m.yearMonth === '2026-11')!;
    const dec = report.months.find((m) => m.yearMonth === '2026-12')!;
    expect(nov.transactionCount).toBe(0);
    expect(nov.matchesNextMonth).toBe(true);
    expect(nov.alignmentState).not.toBe('missing');
    expect(nov.alignmentState).not.toBe('gap');
    expect(dec.openingGapMinorUnits).toBe(0);
    expect(dec.alignmentState).toBe('aligned');
    expect(report.summary.gapMonths).toBe(0);
  });

  it('closes the gap to zero and aligns all months once Sep & Oct transactions are backfilled', () => {
    const report = buildAccountTimeline(
      sampleAccount,
      [
        {
          yearMonth: '2026-08',
          inflowMinorUnits: 200_000,
          outflowMinorUnits: 150_000,
          transactionCount: 3,
        },
        {
          yearMonth: '2026-09',
          inflowMinorUnits: 200_000,
          outflowMinorUnits: 140_000,
          transactionCount: 4,
        },
        {
          yearMonth: '2026-10',
          inflowMinorUnits: 200_000,
          outflowMinorUnits: 150_000,
          transactionCount: 4,
        },
        {
          yearMonth: '2026-11',
          inflowMinorUnits: 300_000,
          outflowMinorUnits: 260_000,
          transactionCount: 5,
        },
        {
          yearMonth: '2026-12',
          inflowMinorUnits: 300_000,
          outflowMinorUnits: 260_000,
          transactionCount: 4,
        },
      ],
      [
        {
          yearMonth: '2026-08',
          status: 'done',
          expectedOpeningMinorUnits: 300_000,
          expectedClosingMinorUnits: 350_000,
          anchorDateTime: null,
          notes: '',
          markedDoneAt: '2026-12-31T00:00:00.000Z',
        },
        {
          yearMonth: '2026-12',
          status: 'done',
          expectedOpeningMinorUnits: 500_000,
          expectedClosingMinorUnits: 540_000,
          anchorDateTime: null,
          notes: '',
          markedDoneAt: '2026-12-31T00:00:00.000Z',
        },
      ],
      '2026-12',
    );

    const dec = report.months.find((m) => m.yearMonth === '2026-12')!;
    expect(dec.openingGapMinorUnits).toBe(0);
    expect(dec.closingGapMinorUnits).toBe(0);
    expect(dec.alignmentState).toBe('aligned');
    expect(report.summary.gapMonths).toBe(0);
    expect(report.summary.missingMonths).toBe(0);
    expect(report.summary.totalAbsGapMinorUnits).toBe(0);
  });

  it('paginates timeline months via limit and beforeMonth while keeping full summary accurate', () => {
    const page1 = buildAccountTimeline(
      sampleAccount,
      [
        {
          yearMonth: '2026-01',
          inflowMinorUnits: 100_000,
          outflowMinorUnits: 50_000,
          transactionCount: 2,
        },
        {
          yearMonth: '2026-12',
          inflowMinorUnits: 100_000,
          outflowMinorUnits: 50_000,
          transactionCount: 2,
        },
      ],
      [],
      '2026-12',
      { limit: 6 },
    );

    expect(page1.summary.totalMonths).toBe(12);
    expect(page1.overview).toHaveLength(12);
    expect(page1.months.map((m) => m.yearMonth)).toEqual([
      '2026-12',
      '2026-11',
      '2026-10',
      '2026-09',
      '2026-08',
      '2026-07',
    ]);
    expect(page1.hasMore).toBe(true);
    expect(page1.nextBeforeMonth).toBe('2026-07');

    const page2 = buildAccountTimeline(
      sampleAccount,
      [
        {
          yearMonth: '2026-01',
          inflowMinorUnits: 100_000,
          outflowMinorUnits: 50_000,
          transactionCount: 2,
        },
        {
          yearMonth: '2026-12',
          inflowMinorUnits: 100_000,
          outflowMinorUnits: 50_000,
          transactionCount: 2,
        },
      ],
      [],
      '2026-12',
      { limit: 6, beforeMonth: page1.nextBeforeMonth! },
    );

    expect(page2.months.map((m) => m.yearMonth)).toEqual([
      '2026-06',
      '2026-05',
      '2026-04',
      '2026-03',
      '2026-02',
      '2026-01',
    ]);
    expect(page2.hasMore).toBe(false);
    expect(page2.nextBeforeMonth).toBeNull();
    expect(page2.earliestYearMonth).toBe('2026-01');
  });

  it('uses account.openingBalanceDate as an implicit anchor when backfilling earlier months', () => {
    const accountWithDate = {
      ...sampleAccount,
      openingBalanceMinorUnits: 400_000,
      openingBalanceDate: '2026-12-01',
    };
    const report = buildAccountTimeline(
      accountWithDate,
      [
        {
          yearMonth: '2026-11',
          inflowMinorUnits: 100_000,
          outflowMinorUnits: 40_000,
          transactionCount: 3,
        },
        {
          yearMonth: '2026-12',
          inflowMinorUnits: 150_000,
          outflowMinorUnits: 50_000,
          transactionCount: 4,
        },
      ],
      [],
      '2026-12',
    );

    const nov = report.months.find((m) => m.yearMonth === '2026-11')!;
    const dec = report.months.find((m) => m.yearMonth === '2026-12')!;
    expect(dec.computedOpeningMinorUnits).toBe(400_000);
    expect(dec.computedClosingMinorUnits).toBe(500_000);
    expect(nov.computedClosingMinorUnits).toBe(400_000);
    expect(nov.computedOpeningMinorUnits).toBe(340_000);
  });
});
