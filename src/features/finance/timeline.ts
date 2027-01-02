import type {
  AccountMonthStatementRecord,
  AccountRecord,
  AccountTimelineReport,
  TimelineAlignmentState,
  TimelineFlaggedItem,
  TimelineMonthNode,
  TimelineMonthStatus,
  TimelineTransferItem,
} from './types';

export type MonthLedgerActivity = {
  yearMonth: string;
  inflowMinorUnits: number;
  outflowMinorUnits: number;
  transactionCount: number;
  flaggedItems?: TimelineFlaggedItem[];
  transferItems?: TimelineTransferItem[];
};

export type MonthReconciliationInput = {
  yearMonth: string;
  status: TimelineMonthStatus;
  expectedOpeningMinorUnits: number | null;
  expectedClosingMinorUnits: number | null;
  anchorDateTime: string | null;
  notes: string;
  markedDoneAt: string | null;
};

function parseYearMonth(ym: string): { year: number; month: number } {
  const [y, m] = ym.split('-').map(Number);
  return { year: y, month: m };
}

function formatYearMonth(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, '0')}`;
}

function enumerateMonths(startYm: string, endYm: string): string[] {
  const start = parseYearMonth(startYm);
  const end = parseYearMonth(endYm);
  const result: string[] = [];
  let y = start.year;
  let m = start.month;
  let guard = 0;
  while ((y < end.year || (y === end.year && m <= end.month)) && guard < 240) {
    result.push(formatYearMonth(y, m));
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
    guard += 1;
  }
  return result;
}

function monthLabel(ym: string): string {
  const { year, month } = parseYearMonth(ym);
  return new Intl.DateTimeFormat('en-US', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(year, month - 1, 1)));
}

function monthBounds(ym: string): { fromDate: string; toDate: string } {
  const { year, month } = parseYearMonth(ym);
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return {
    fromDate: `${ym}-01`,
    toDate: `${ym}-${String(lastDay).padStart(2, '0')}`,
  };
}

export function buildAccountTimeline(
  account: AccountRecord,
  activities: MonthLedgerActivity[],
  reconciliations: MonthReconciliationInput[],
  todayYearMonth: string,
  options: {
    limit?: number;
    beforeMonth?: string;
    statementsByMonth?: Map<string, AccountMonthStatementRecord[]>;
  } = {},
): AccountTimelineReport {
  const activityByMonth = new Map(activities.map((a) => [a.yearMonth, a]));
  const reconByMonth = new Map(reconciliations.map((r) => [r.yearMonth, r]));
  const statementsByMonth =
    options.statementsByMonth ?? new Map<string, AccountMonthStatementRecord[]>();

  const openingYm = account.openingBalanceDate?.slice(0, 7);
  const allKeys = [
    ...activityByMonth.keys(),
    ...reconByMonth.keys(),
    ...statementsByMonth.keys(),
    ...(openingYm ? [openingYm] : []),
    todayYearMonth,
  ].sort((a, b) => a.localeCompare(b));

  const minMonth = allKeys[0] ?? todayYearMonth;
  const maxMonth = allKeys[allKeys.length - 1] ?? todayYearMonth;
  const monthKeys = enumerateMonths(minMonth, maxMonth);

  const rawMonths = monthKeys.map((ym) => {
    const act = activityByMonth.get(ym);
    const rec = reconByMonth.get(ym);
    const inflow = act?.inflowMinorUnits ?? 0;
    const outflow = act?.outflowMinorUnits ?? 0;
    return {
      yearMonth: ym,
      inflowMinorUnits: inflow,
      outflowMinorUnits: outflow,
      netChangeMinorUnits: inflow - outflow,
      transactionCount: act?.transactionCount ?? 0,
      flaggedItems: act?.flaggedItems ?? [],
      transferItems: act?.transferItems ?? [],
      status: rec?.status ?? ('open' as TimelineMonthStatus),
      expectedOpeningMinorUnits: rec?.expectedOpeningMinorUnits ?? null,
      expectedClosingMinorUnits: rec?.expectedClosingMinorUnits ?? null,
      anchorDateTime: rec?.anchorDateTime ?? null,
      notes: rec?.notes ?? '',
      markedDoneAt: rec?.markedDoneAt ?? null,
    };
  });

  // Find first explicit anchor (expected opening or expected closing) to support
  // out-of-order backfilling (e.g., enter Dec 2026 first, then backfill Nov, Aug, Sep, Oct).
  const firstAnchorIdx = rawMonths.findIndex(
    (m) => m.expectedOpeningMinorUnits !== null || m.expectedClosingMinorUnits !== null,
  );

  const computedOpenings = new Array<number>(rawMonths.length).fill(0);
  const computedClosings = new Array<number>(rawMonths.length).fill(0);

  if (firstAnchorIdx === -1) {
    const openingIdx = openingYm ? rawMonths.findIndex((m) => m.yearMonth === openingYm) : -1;
    if (openingIdx !== -1) {
      // Anchor at the account's starting balance month, then propagate both backward (backfill) and forward.
      computedOpenings[openingIdx] = account.openingBalanceMinorUnits;
      computedClosings[openingIdx] =
        account.openingBalanceMinorUnits + rawMonths[openingIdx].netChangeMinorUnits;

      let nextOpening = computedOpenings[openingIdx];
      for (let i = openingIdx - 1; i >= 0; i -= 1) {
        computedClosings[i] = nextOpening;
        computedOpenings[i] = nextOpening - rawMonths[i].netChangeMinorUnits;
        nextOpening = computedOpenings[i];
      }

      let running = computedClosings[openingIdx];
      for (let i = openingIdx + 1; i < rawMonths.length; i += 1) {
        computedOpenings[i] = running;
        computedClosings[i] = running + rawMonths[i].netChangeMinorUnits;
        running = computedClosings[i];
      }
    } else {
      // No explicit checkpoints or starting date yet: chain forward from the account's starting balance.
      let running = account.openingBalanceMinorUnits;
      for (let i = 0; i < rawMonths.length; i += 1) {
        computedOpenings[i] = running;
        computedClosings[i] = running + rawMonths[i].netChangeMinorUnits;
        running = computedClosings[i];
      }
    }
  } else {
    // Anchor at firstAnchorIdx, then propagate backward to earlier months and forward to later months.
    const anchor = rawMonths[firstAnchorIdx];
    const anchorOpening =
      anchor.expectedOpeningMinorUnits !== null
        ? anchor.expectedOpeningMinorUnits
        : anchor.expectedClosingMinorUnits! - anchor.netChangeMinorUnits;

    computedOpenings[firstAnchorIdx] = anchorOpening;
    computedClosings[firstAnchorIdx] = anchorOpening + anchor.netChangeMinorUnits;

    // Backward propagation for months before the first anchor
    let nextOpening = anchorOpening;
    for (let i = firstAnchorIdx - 1; i >= 0; i -= 1) {
      computedClosings[i] = nextOpening;
      computedOpenings[i] = nextOpening - rawMonths[i].netChangeMinorUnits;
      nextOpening = computedOpenings[i];
    }

    // Forward propagation from the first anchor onward
    let prevEffectiveClosing =
      anchor.expectedClosingMinorUnits !== null
        ? anchor.expectedClosingMinorUnits
        : computedClosings[firstAnchorIdx];

    for (let i = firstAnchorIdx + 1; i < rawMonths.length; i += 1) {
      const m = rawMonths[i];
      // Start from previous month's effective closing unless this month has its own opening anchor
      computedOpenings[i] = prevEffectiveClosing;
      const effectiveStart =
        m.expectedOpeningMinorUnits !== null ? m.expectedOpeningMinorUnits : computedOpenings[i];
      computedClosings[i] = effectiveStart + m.netChangeMinorUnits;
      prevEffectiveClosing =
        m.expectedClosingMinorUnits !== null ? m.expectedClosingMinorUnits : computedClosings[i];
    }
  }

  let doneMonths = 0;
  let alignedMonths = 0;
  let gapMonths = 0;
  let missingMonths = 0;
  let totalAbsGapMinorUnits = 0;

  const nodes: TimelineMonthNode[] = rawMonths.map((m, i) => {
    const openingGapMinorUnits =
      i > 0 && m.expectedOpeningMinorUnits !== null
        ? m.expectedOpeningMinorUnits - computedOpenings[i]
        : null;
    const closingGapMinorUnits =
      m.expectedClosingMinorUnits !== null
        ? m.expectedClosingMinorUnits - computedClosings[i]
        : null;

    const nextMonth = i < rawMonths.length - 1 ? rawMonths[i + 1] : null;
    const effectiveClosing =
      m.expectedClosingMinorUnits !== null ? m.expectedClosingMinorUnits : computedClosings[i];
    const matchesNextMonth = nextMonth
      ? nextMonth.expectedOpeningMinorUnits !== null
        ? effectiveClosing === nextMonth.expectedOpeningMinorUnits
        : true
      : true;

    const hasOpeningGap = openingGapMinorUnits !== null && openingGapMinorUnits !== 0;
    const hasClosingGap = closingGapMinorUnits !== null && closingGapMinorUnits !== 0;
    const hasGap = hasOpeningGap || hasClosingGap;
    const isZeroActivityUnreconciled =
      m.transactionCount === 0 &&
      m.status !== 'done' &&
      m.expectedOpeningMinorUnits === null &&
      m.expectedClosingMinorUnits === null;

    let alignmentState: TimelineAlignmentState;
    if (hasGap) {
      alignmentState = 'gap';
      gapMonths += 1;
      totalAbsGapMinorUnits +=
        Math.abs(openingGapMinorUnits ?? 0) + Math.abs(closingGapMinorUnits ?? 0);
    } else if (m.status === 'done') {
      alignmentState = 'aligned';
      doneMonths += 1;
      alignedMonths += 1;
    } else if (isZeroActivityUnreconciled && !matchesNextMonth) {
      alignmentState = 'missing';
      missingMonths += 1;
    } else if (isZeroActivityUnreconciled) {
      alignmentState = 'in-progress';
    } else {
      alignmentState = 'in-progress';
    }

    const { fromDate, toDate } = monthBounds(m.yearMonth);
    return {
      yearMonth: m.yearMonth,
      label: monthLabel(m.yearMonth),
      fromDate,
      toDate,
      status: m.status,
      alignmentState,
      transactionCount: m.transactionCount,
      inflowMinorUnits: m.inflowMinorUnits,
      outflowMinorUnits: m.outflowMinorUnits,
      netChangeMinorUnits: m.netChangeMinorUnits,
      computedOpeningMinorUnits: computedOpenings[i],
      computedClosingMinorUnits: computedClosings[i],
      expectedOpeningMinorUnits: m.expectedOpeningMinorUnits,
      expectedClosingMinorUnits: m.expectedClosingMinorUnits,
      openingGapMinorUnits,
      closingGapMinorUnits,
      matchesNextMonth,
      flaggedItems: m.flaggedItems,
      transferItems: m.transferItems,
      statements: statementsByMonth.get(m.yearMonth) ?? [],
      anchorDateTime: m.anchorDateTime,
      notes: m.notes,
      markedDoneAt: m.markedDoneAt,
    };
  });

  // Reverse to newest-first for display (Dec 2026 at top, scrolling back through Nov, Oct, Sep, Aug)
  nodes.reverse();

  const overview = [...nodes]
    .reverse()
    .map((n) => ({ yearMonth: n.yearMonth, alignmentState: n.alignmentState }));
  const earliestNode = nodes[nodes.length - 1];
  const limit = Math.min(120, Math.max(1, Math.floor(options.limit ?? 6)));
  const filtered = options.beforeMonth
    ? nodes.filter((n) => n.yearMonth < options.beforeMonth!)
    : nodes;
  const pageMonths = filtered.slice(0, limit);
  const hasMore = filtered.length > pageMonths.length;
  const nextBeforeMonth =
    hasMore && pageMonths.length > 0 ? pageMonths[pageMonths.length - 1].yearMonth : null;

  return {
    account,
    months: pageMonths,
    overview,
    hasMore,
    nextBeforeMonth,
    earliestYearMonth: earliestNode?.yearMonth ?? todayYearMonth,
    earliestLabel: earliestNode?.label ?? monthLabel(todayYearMonth),
    summary: {
      totalMonths: nodes.length,
      doneMonths,
      alignedMonths,
      gapMonths,
      missingMonths,
      totalAbsGapMinorUnits,
    },
  };
}
