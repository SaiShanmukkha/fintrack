'use client';

import { useState } from 'react';
import Link from 'next/link';
import { formatMoney } from '@/lib/format-money';
import type {
  ReportAccountBreakdown,
  ReportTimeBucket,
  ReportWeekdayTotal,
} from '@/features/finance/report-types';

const CATEGORY_COLORS: Record<string, string> = {
  green: '#1b8a62',
  blue: '#2f7db8',
  purple: '#7c66c4',
  orange: '#d87a42',
  yellow: '#c89b2c',
  red: '#c85046',
  pink: '#c75a90',
  gray: '#6f8177',
};

const FALLBACK_PALETTE = [
  '#1b8a62',
  '#2f7db8',
  '#d87a42',
  '#7c66c4',
  '#c89b2c',
  '#c75a90',
  '#c85046',
  '#4f8f8b',
];

export function resolveChartColor(color: string | undefined, index: number): string {
  if (color && CATEGORY_COLORS[color]) return CATEGORY_COLORS[color];
  return FALLBACK_PALETTE[index % FALLBACK_PALETTE.length];
}

function currencyDecimals(currency: string): number {
  return (
    new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency,
    }).resolvedOptions().maximumFractionDigits ?? 2
  );
}

function formatCompactMoney(minorUnits: number, currency: string): string {
  const decimals = currencyDecimals(currency);
  const major = minorUnits / 10 ** decimals;
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
    notation: Math.abs(major) >= 1000 ? 'compact' : 'standard',
    maximumFractionDigits: Math.abs(major) >= 1000 ? 1 : 0,
  }).format(major);
}

export type CashFlowChartMode = 'bars' | 'area' | 'cumulative';

export function CashFlowChart({
  series,
  currency,
}: {
  series: ReportTimeBucket[];
  currency: string;
}) {
  const [mode, setMode] = useState<CashFlowChartMode>('bars');
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
  const [showIncome, setShowIncome] = useState(true);
  const [showExpenses, setShowExpenses] = useState(true);
  const [showLoans, setShowLoans] = useState(true);
  const [showNetLine, setShowNetLine] = useState(true);

  if (series.length === 0) {
    return <p className="report-empty-inline">No time-series data for the selected filters.</p>;
  }

  const width = 760;
  const height = 264;
  const padLeft = 62;
  const padRight = 20;
  const padTop = 18;
  const padBottom = 38;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  let minVal = 0;
  let maxVal = 0;

  if (mode === 'cumulative') {
    for (const point of series) {
      minVal = Math.min(minVal, point.cumulativeNetMinorUnits);
      maxVal = Math.max(maxVal, point.cumulativeNetMinorUnits);
    }
  } else {
    for (const point of series) {
      if (showIncome) maxVal = Math.max(maxVal, point.incomeMinorUnits);
      if (showExpenses) maxVal = Math.max(maxVal, Math.max(0, point.netExpenseMinorUnits));
      if (showLoans) maxVal = Math.max(maxVal, point.loanPaymentMinorUnits);
      if (showNetLine && mode === 'bars') {
        maxVal = Math.max(maxVal, point.netCashFlowMinorUnits);
        minVal = Math.min(minVal, point.netCashFlowMinorUnits);
      }
    }
  }

  if (maxVal === 0 && minVal === 0) maxVal = 10000;
  const paddedMax = maxVal > 0 ? Math.ceil(maxVal * 1.12) : 0;
  const paddedMin = minVal < 0 ? Math.floor(minVal * 1.12) : 0;
  const span = Math.max(1, paddedMax - paddedMin);

  const yFor = (val: number) => padTop + ((paddedMax - val) / span) * plotH;
  const zeroY = yFor(0);
  const slotW = plotW / Math.max(1, series.length);
  const xCenter = (index: number) => padLeft + slotW * index + slotW / 2;

  const gridTicks = 4;
  const yTicks = Array.from({ length: gridTicks + 1 }, (_, i) => {
    const ratio = i / gridTicks;
    const value = Math.round(paddedMax - ratio * span);
    return { value, y: padTop + ratio * plotH };
  });

  const maxLabels = 8;
  const labelStride = Math.max(1, Math.ceil(series.length / maxLabels));

  const buildPath = (values: number[]) =>
    values
      .map(
        (val, idx) => `${idx === 0 ? 'M' : 'L'} ${xCenter(idx).toFixed(1)} ${yFor(val).toFixed(1)}`,
      )
      .join(' ');

  const buildAreaPath = (values: number[]) => {
    if (values.length === 0) return '';
    const line = buildPath(values);
    const lastX = xCenter(values.length - 1).toFixed(1);
    const firstX = xCenter(0).toFixed(1);
    return `${line} L ${lastX} ${zeroY.toFixed(1)} L ${firstX} ${zeroY.toFixed(1)} Z`;
  };

  const activePoint = hoveredIndex !== null ? series[hoveredIndex] : null;
  const visibleBarCount = [showIncome, showExpenses, showLoans].filter(Boolean).length;
  const barGap = 2;
  const groupW = Math.min(44, Math.max(8, slotW * 0.68));
  const barW =
    visibleBarCount > 0
      ? Math.max(3, (groupW - barGap * (visibleBarCount - 1)) / visibleBarCount)
      : 0;

  return (
    <div className="bi-chart-block">
      <div className="bi-chart-toolbar">
        <div className="bi-mode-tabs" role="tablist" aria-label="Cash flow chart style">
          {(
            [
              ['bars', 'Bars + Net'],
              ['area', 'Trend Lines'],
              ['cumulative', 'Cumulative Net'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={mode === id}
              className={`bi-mode-tab ${mode === id ? 'is-active' : ''}`}
              onClick={() => setMode(id)}
            >
              {label}
            </button>
          ))}
        </div>

        {mode !== 'cumulative' && (
          <div className="bi-legend-toggles" aria-label="Toggle chart series">
            <button
              type="button"
              className={`bi-legend-pill ${showIncome ? 'is-on' : 'is-off'}`}
              onClick={() => setShowIncome((v) => !v)}
            >
              <i style={{ background: '#1b8a62' }} /> Income
            </button>
            <button
              type="button"
              className={`bi-legend-pill ${showExpenses ? 'is-on' : 'is-off'}`}
              onClick={() => setShowExpenses((v) => !v)}
            >
              <i style={{ background: '#d87a42' }} /> Net expenses
            </button>
            <button
              type="button"
              className={`bi-legend-pill ${showLoans ? 'is-on' : 'is-off'}`}
              onClick={() => setShowLoans((v) => !v)}
            >
              <i style={{ background: '#7c66c4' }} /> Loans
            </button>
            {mode === 'bars' && (
              <button
                type="button"
                className={`bi-legend-pill ${showNetLine ? 'is-on' : 'is-off'}`}
                onClick={() => setShowNetLine((v) => !v)}
              >
                <i style={{ background: '#2f7db8' }} /> Net cash flow
              </button>
            )}
          </div>
        )}
      </div>

      <div className="bi-svg-stage" onMouseLeave={() => setHoveredIndex(null)}>
        <svg
          className="bi-svg"
          viewBox={`0 0 ${width} ${height}`}
          role="img"
          aria-label={`Interactive cash flow chart in ${currency}`}
        >
          {/* Y-axis gridlines */}
          {yTicks.map((tick, idx) => (
            <g key={`tick-${idx}`}>
              <line
                x1={padLeft}
                x2={width - padRight}
                y1={tick.y}
                y2={tick.y}
                className="bi-grid-line"
              />
              <text x={padLeft - 8} y={tick.y + 4} textAnchor="end" className="bi-axis-label">
                {formatCompactMoney(tick.value, currency)}
              </text>
            </g>
          ))}

          {/* Zero baseline */}
          <line x1={padLeft} x2={width - padRight} y1={zeroY} y2={zeroY} className="bi-zero-line" />

          {/* Hover column highlight */}
          {hoveredIndex !== null && (
            <rect
              x={padLeft + slotW * hoveredIndex}
              y={padTop}
              width={slotW}
              height={plotH}
              className="bi-hover-band"
              rx={4}
            />
          )}

          {/* Bars mode */}
          {mode === 'bars' &&
            series.map((point, idx) => {
              const items: { key: string; value: number; color: string }[] = [];
              if (showIncome)
                items.push({ key: 'in', value: point.incomeMinorUnits, color: '#1b8a62' });
              if (showExpenses) {
                items.push({
                  key: 'ex',
                  value: Math.max(0, point.netExpenseMinorUnits),
                  color: '#d87a42',
                });
              }
              if (showLoans)
                items.push({ key: 'ln', value: point.loanPaymentMinorUnits, color: '#7c66c4' });
              const startX = xCenter(idx) - groupW / 2;

              return (
                <g key={point.bucket}>
                  {items.map((bar, barIdx) => {
                    const topY = yFor(bar.value);
                    const barH = Math.max(bar.value > 0 ? 2 : 0, zeroY - topY);
                    return (
                      <rect
                        key={bar.key}
                        x={startX + barIdx * (barW + barGap)}
                        y={topY}
                        width={barW}
                        height={barH}
                        rx={Math.min(4, barW / 2)}
                        fill={bar.color}
                        opacity={hoveredIndex === null || hoveredIndex === idx ? 0.92 : 0.45}
                      />
                    );
                  })}
                </g>
              );
            })}

          {/* Net Cash Flow Overlay Line in Bars Mode */}
          {mode === 'bars' && showNetLine && series.length > 0 && (
            <g>
              <path
                d={buildPath(series.map((p) => p.netCashFlowMinorUnits))}
                fill="none"
                stroke="#2f7db8"
                strokeWidth={2.5}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
              {series.map((point, idx) => (
                <circle
                  key={`net-${point.bucket}`}
                  cx={xCenter(idx)}
                  cy={yFor(point.netCashFlowMinorUnits)}
                  r={hoveredIndex === idx ? 5 : series.length <= 16 ? 3 : 0}
                  fill="#2f7db8"
                  stroke="var(--surface)"
                  strokeWidth={1.8}
                />
              ))}
            </g>
          )}

          {/* Area Trend Mode */}
          {mode === 'area' && (
            <g>
              {showIncome && (
                <>
                  <path
                    d={buildAreaPath(series.map((p) => p.incomeMinorUnits))}
                    fill="#1b8a62"
                    fillOpacity={0.14}
                  />
                  <path
                    d={buildPath(series.map((p) => p.incomeMinorUnits))}
                    fill="none"
                    stroke="#1b8a62"
                    strokeWidth={2.4}
                    strokeLinejoin="round"
                  />
                </>
              )}
              {showExpenses && (
                <>
                  <path
                    d={buildAreaPath(series.map((p) => Math.max(0, p.netExpenseMinorUnits)))}
                    fill="#d87a42"
                    fillOpacity={0.14}
                  />
                  <path
                    d={buildPath(series.map((p) => Math.max(0, p.netExpenseMinorUnits)))}
                    fill="none"
                    stroke="#d87a42"
                    strokeWidth={2.4}
                    strokeLinejoin="round"
                  />
                </>
              )}
              {showLoans && (
                <path
                  d={buildPath(series.map((p) => p.loanPaymentMinorUnits))}
                  fill="none"
                  stroke="#7c66c4"
                  strokeWidth={2}
                  strokeDasharray="5 4"
                  strokeLinejoin="round"
                />
              )}
              {hoveredIndex !== null && (
                <>
                  {showIncome && (
                    <circle
                      cx={xCenter(hoveredIndex)}
                      cy={yFor(series[hoveredIndex].incomeMinorUnits)}
                      r={4.5}
                      fill="#1b8a62"
                      stroke="var(--surface)"
                      strokeWidth={2}
                    />
                  )}
                  {showExpenses && (
                    <circle
                      cx={xCenter(hoveredIndex)}
                      cy={yFor(Math.max(0, series[hoveredIndex].netExpenseMinorUnits))}
                      r={4.5}
                      fill="#d87a42"
                      stroke="var(--surface)"
                      strokeWidth={2}
                    />
                  )}
                </>
              )}
            </g>
          )}

          {/* Cumulative Net Mode */}
          {mode === 'cumulative' && (
            <g>
              <path
                d={buildAreaPath(series.map((p) => p.cumulativeNetMinorUnits))}
                fill="#1b8a62"
                fillOpacity={0.16}
              />
              <path
                d={buildPath(series.map((p) => p.cumulativeNetMinorUnits))}
                fill="none"
                stroke="#1b8a62"
                strokeWidth={2.8}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
              {series.map((point, idx) => (
                <circle
                  key={`cum-${point.bucket}`}
                  cx={xCenter(idx)}
                  cy={yFor(point.cumulativeNetMinorUnits)}
                  r={hoveredIndex === idx ? 5.5 : series.length <= 16 ? 3 : 0}
                  fill={point.cumulativeNetMinorUnits >= 0 ? '#1b8a62' : '#c85046'}
                  stroke="var(--surface)"
                  strokeWidth={2}
                />
              ))}
            </g>
          )}

          {/* X-axis labels */}
          {series.map((point, idx) => {
            if (idx % labelStride !== 0 && idx !== series.length - 1) return null;
            return (
              <text
                key={`lbl-${point.bucket}`}
                x={xCenter(idx)}
                y={height - 12}
                textAnchor="middle"
                className="bi-axis-label"
              >
                {point.label}
              </text>
            );
          })}

          {/* Invisible hover hit zones */}
          {series.map((point, idx) => (
            <rect
              key={`hit-${point.bucket}`}
              x={padLeft + slotW * idx}
              y={padTop}
              width={slotW}
              height={plotH}
              fill="transparent"
              className="bi-hit-zone"
              onMouseEnter={() => setHoveredIndex(idx)}
              onFocus={() => setHoveredIndex(idx)}
            />
          ))}
        </svg>

        {activePoint && (
          <div className="bi-tooltip-bar" role="status">
            <strong>{activePoint.label}</strong>
            <span>
              <i style={{ background: '#1b8a62' }} /> Income:{' '}
              <b>{formatMoney(activePoint.incomeMinorUnits, currency)}</b>
            </span>
            <span>
              <i style={{ background: '#d87a42' }} /> Net spend:{' '}
              <b>{formatMoney(activePoint.netExpenseMinorUnits, currency)}</b>
            </span>
            {activePoint.loanPaymentMinorUnits > 0 && (
              <span>
                <i style={{ background: '#7c66c4' }} /> Loans:{' '}
                <b>{formatMoney(activePoint.loanPaymentMinorUnits, currency)}</b>
              </span>
            )}
            <span>
              <i style={{ background: '#2f7db8' }} /> Net:{' '}
              <b className={activePoint.netCashFlowMinorUnits < 0 ? 'is-neg' : 'is-pos'}>
                {formatMoney(activePoint.netCashFlowMinorUnits, currency)}
              </b>
            </span>
            <span>
              Cumulative:{' '}
              <b className={activePoint.cumulativeNetMinorUnits < 0 ? 'is-neg' : 'is-pos'}>
                {formatMoney(activePoint.cumulativeNetMinorUnits, currency)}
              </b>
            </span>
          </div>
        )}
      </div>
    </div>
  );
}

export type DonutSlice = {
  id: string;
  label: string;
  amountMinorUnits: number;
  sharePercent: number;
  count: number;
  color: string;
  sublabel?: string;
};

type DonutArc = DonutSlice & {
  fill: string;
  arcLength: number;
  offset: number;
};

function buildDonutArcs(slices: DonutSlice[], total: number, circumference: number): DonutArc[] {
  const arcs: DonutArc[] = [];
  let accumulated = 0;
  for (let idx = 0; idx < slices.length; idx += 1) {
    const slice = slices[idx];
    const ratio = slice.amountMinorUnits / total;
    const arcLength = Math.max(2, ratio * circumference);
    arcs.push({
      ...slice,
      fill: resolveChartColor(slice.color, idx),
      arcLength,
      offset: circumference - accumulated,
    });
    accumulated += ratio * circumference;
  }
  return arcs;
}

export function DonutBreakdownChart({
  slices,
  currency,
  totalLabel,
  emptyMessage,
  selectedIds = [],
  onToggleSelect,
}: {
  slices: DonutSlice[];
  currency: string;
  totalLabel: string;
  emptyMessage: string;
  selectedIds?: string[];
  onToggleSelect?: (id: string) => void;
}) {
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const positiveSlices = slices.filter((slice) => slice.amountMinorUnits > 0);
  const total = positiveSlices.reduce((sum, slice) => sum + slice.amountMinorUnits, 0);

  if (positiveSlices.length === 0 || total <= 0) {
    return <p className="report-empty-inline">{emptyMessage}</p>;
  }

  const radius = 72;
  const strokeWidth = 24;
  const circumference = 2 * Math.PI * radius;
  const hoveredSlice = positiveSlices.find((slice) => slice.id === hoveredId) ?? null;
  const arcs = buildDonutArcs(positiveSlices, total, circumference);

  return (
    <div className="bi-donut-layout">
      <div className="bi-donut-ring-wrap">
        <svg viewBox="0 0 190 190" className="bi-donut-svg" role="img" aria-label={totalLabel}>
          <circle
            cx={95}
            cy={95}
            r={radius}
            fill="none"
            stroke="var(--border-soft)"
            strokeWidth={strokeWidth}
          />
          <g transform="rotate(-90 95 95)">
            {arcs.map((arc) => {
              const isSelected = selectedIds.includes(arc.id);
              const isHovered = hoveredId === arc.id;
              const dimmed =
                (hoveredId !== null && !isHovered) || (selectedIds.length > 0 && !isSelected);
              return (
                <circle
                  key={arc.id}
                  cx={95}
                  cy={95}
                  r={radius}
                  fill="none"
                  stroke={arc.fill}
                  strokeWidth={isHovered || isSelected ? strokeWidth + 4 : strokeWidth}
                  strokeDasharray={`${Math.max(0, arc.arcLength - 1.5)} ${circumference}`}
                  strokeDashoffset={arc.offset}
                  opacity={dimmed ? 0.35 : 1}
                  className={onToggleSelect ? 'bi-donut-slice is-clickable' : 'bi-donut-slice'}
                  onMouseEnter={() => setHoveredId(arc.id)}
                  onMouseLeave={() => setHoveredId(null)}
                  onClick={() => onToggleSelect?.(arc.id)}
                />
              );
            })}
          </g>
        </svg>
        <div className="bi-donut-center">
          <small>{hoveredSlice ? hoveredSlice.label : totalLabel}</small>
          <strong>
            {formatMoney(hoveredSlice ? hoveredSlice.amountMinorUnits : total, currency)}
          </strong>
          <span>
            {hoveredSlice
              ? `${hoveredSlice.sharePercent.toFixed(1)}% · ${hoveredSlice.count} tx`
              : `${positiveSlices.length} ${positiveSlices.length === 1 ? 'group' : 'groups'}`}
          </span>
        </div>
      </div>

      <div className="bi-donut-legend">
        {arcs.slice(0, 8).map((arc) => {
          const isSelected = selectedIds.includes(arc.id);
          return (
            <button
              key={arc.id}
              type="button"
              className={`bi-donut-legend-row ${hoveredId === arc.id ? 'is-hovered' : ''} ${isSelected ? 'is-selected' : ''}`}
              onMouseEnter={() => setHoveredId(arc.id)}
              onMouseLeave={() => setHoveredId(null)}
              onClick={() => onToggleSelect?.(arc.id)}
              title={
                onToggleSelect
                  ? `Click to ${isSelected ? 'remove' : 'filter by'} ${arc.label}`
                  : arc.label
              }
            >
              <span className="bi-donut-dot" style={{ background: arc.fill }} />
              <span className="bi-donut-label">
                <b>{arc.label}</b>
                {arc.sublabel && <small>{arc.sublabel}</small>}
              </span>
              <span className="bi-donut-values">
                <strong>{formatMoney(arc.amountMinorUnits, currency)}</strong>
                <small>{arc.sharePercent.toFixed(1)}%</small>
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function AccountComparisonChart({
  accounts,
  currency,
  selectedAccountIds = [],
  onToggleAccount,
}: {
  accounts: ReportAccountBreakdown[];
  currency: string;
  selectedAccountIds?: string[];
  onToggleAccount?: (accountId: string) => void;
}) {
  if (accounts.length === 0) {
    return <p className="report-empty-inline">No accounts match the selected filters.</p>;
  }

  const maxFlow = Math.max(
    1,
    ...accounts.map((acc) =>
      Math.max(
        acc.incomeMinorUnits,
        Math.max(0, acc.netExpenseMinorUnits) + acc.loanPaymentMinorUnits,
      ),
    ),
  );

  return (
    <div className="bi-account-chart">
      {accounts.map((account) => {
        const outflow = Math.max(0, account.netExpenseMinorUnits) + account.loanPaymentMinorUnits;
        const inflowPct = Math.min(100, (account.incomeMinorUnits / maxFlow) * 100);
        const outflowPct = Math.min(100, (outflow / maxFlow) * 100);
        const isSelected = selectedAccountIds.includes(account.accountId);
        return (
          <div
            key={account.accountId}
            className={`bi-account-row ${isSelected ? 'is-selected' : ''}`}
          >
            <div className="bi-account-row-head">
              <div className="bi-account-row-title">
                {onToggleAccount ? (
                  <button
                    type="button"
                    className="bi-account-filter-btn"
                    onClick={() => onToggleAccount(account.accountId)}
                    title={`Filter dashboard by ${account.accountName}`}
                  >
                    <strong>{account.accountName}</strong>
                  </button>
                ) : (
                  <strong>{account.accountName}</strong>
                )}
                <small>
                  {account.accountType} · {account.transactionCount}{' '}
                  {account.transactionCount === 1 ? 'entry' : 'entries'}
                </small>
              </div>
              <div className="bi-account-row-metrics">
                <span className="bi-account-balance">
                  Bal: <b>{formatMoney(account.currentBalanceMinorUnits, currency)}</b>
                </span>
                <Link
                  className="detail-inline-link bi-account-open-link"
                  href={`/accounts/${account.accountId}`}
                >
                  Inspect ›
                </Link>
              </div>
            </div>
            <div className="bi-dual-bars">
              <div className="bi-dual-bar-line">
                <span>In</span>
                <div className="bi-bar-track">
                  <i className="bi-bar-fill is-in" style={{ width: `${inflowPct}%` }} />
                </div>
                <b>{formatMoney(account.incomeMinorUnits, currency)}</b>
              </div>
              <div className="bi-dual-bar-line">
                <span>Out</span>
                <div className="bi-bar-track">
                  <i className="bi-bar-fill is-out" style={{ width: `${outflowPct}%` }} />
                </div>
                <b>{formatMoney(outflow, currency)}</b>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function WeekdaySpendChart({
  days,
  currency,
}: {
  days: ReportWeekdayTotal[];
  currency: string;
}) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const maxSpend = Math.max(0, ...days.map((day) => day.amountMinorUnits));

  if (maxSpend === 0) {
    return (
      <p className="report-empty-inline">No expense activity in this window to analyze by day.</p>
    );
  }

  const peakDay = days.reduce(
    (best, day) => (day.amountMinorUnits > best.amountMinorUnits ? day : best),
    days[0],
  );
  const activeDay = hoveredIdx !== null ? days[hoveredIdx] : peakDay;

  return (
    <div className="bi-weekday-chart">
      <div className="bi-weekday-bars">
        {days.map((day, idx) => {
          const heightPct =
            maxSpend > 0
              ? Math.max(day.amountMinorUnits > 0 ? 8 : 2, (day.amountMinorUnits / maxSpend) * 100)
              : 2;
          const isPeak = day.dayIndex === peakDay.dayIndex && day.amountMinorUnits > 0;
          return (
            <button
              key={day.label}
              type="button"
              className={`bi-weekday-col ${isPeak ? 'is-peak' : ''} ${hoveredIdx === idx ? 'is-hovered' : ''}`}
              onMouseEnter={() => setHoveredIdx(idx)}
              onMouseLeave={() => setHoveredIdx(null)}
              onFocus={() => setHoveredIdx(idx)}
              aria-label={`${day.label}: ${formatMoney(day.amountMinorUnits, currency)} across ${day.transactionCount} transactions`}
            >
              <span className="bi-weekday-bar-wrap">
                <i className="bi-weekday-bar" style={{ height: `${heightPct}%` }} />
              </span>
              <small>{day.label}</small>
            </button>
          );
        })}
      </div>
      <div className="bi-weekday-summary">
        <span>
          {hoveredIdx !== null ? activeDay.label : `Peak day: ${peakDay.label}`} ·{' '}
          <strong>{formatMoney(activeDay.amountMinorUnits, currency)}</strong>
        </span>
        <small>
          {activeDay.transactionCount} {activeDay.transactionCount === 1 ? 'expense' : 'expenses'}
          {activeDay.transactionCount > 0
            ? ` · avg ${formatMoney(activeDay.averageMinorUnits, currency)}`
            : ''}
        </small>
      </div>
    </div>
  );
}
