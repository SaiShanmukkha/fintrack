'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { DashboardIcon } from './dashboard-icon';

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function todayLocalParts(): {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
} {
  const now = new Date();
  return {
    year: now.getFullYear(),
    month: now.getMonth(),
    day: now.getDate(),
    hour: now.getHours(),
    minute: now.getMinutes(),
  };
}

function parseValue(
  raw: string | undefined,
): { year: number; month: number; day: number; hour: number; minute: number } | null {
  if (!raw || !raw.trim()) return null;
  const trimmed = raw.trim();
  const match = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const hour = match[4] !== undefined ? Number(match[4]) : 0;
  const minute = match[5] !== undefined ? Number(match[5]) : 0;
  if (month < 0 || month > 11 || day < 1 || day > 31 || hour > 23 || minute > 59) return null;
  return { year, month, day, hour, minute };
}

function formatOutput(
  parts: { year: number; month: number; day: number; hour: number; minute: number },
  mode: 'date' | 'datetime',
): string {
  const datePart = `${parts.year}-${pad2(parts.month + 1)}-${pad2(parts.day)}`;
  if (mode === 'date') return datePart;
  return `${datePart}T${pad2(parts.hour)}:${pad2(parts.minute)}`;
}

function formatDisplay(
  parts: { year: number; month: number; day: number; hour: number; minute: number } | null,
  mode: 'date' | 'datetime',
  placeholder: string,
): string {
  if (!parts) return placeholder;
  const shortMonth = MONTHS[parts.month].slice(0, 3);
  const dateText = `${shortMonth} ${parts.day}, ${parts.year}`;
  if (mode === 'date') return dateText;
  const period = parts.hour >= 12 ? 'PM' : 'AM';
  const hour12 = parts.hour % 12 === 0 ? 12 : parts.hour % 12;
  return `${dateText} · ${hour12}:${pad2(parts.minute)} ${period}`;
}

export function DateTimePicker({
  name,
  mode = 'date',
  value,
  defaultValue,
  onChange,
  required = false,
  placeholder,
  maxDate,
  disabled = false,
  ariaLabel,
}: {
  name?: string;
  mode?: 'date' | 'datetime';
  value?: string;
  defaultValue?: string;
  onChange?: (nextValue: string) => void;
  required?: boolean;
  placeholder?: string;
  maxDate?: string;
  disabled?: boolean;
  ariaLabel?: string;
}) {
  const isControlled = value !== undefined;
  const [internalValue, setInternalValue] = useState(defaultValue ?? '');
  const currentValue = isControlled ? value : internalValue;

  const parsed = useMemo(() => parseValue(currentValue), [currentValue]);
  const [open, setOpen] = useState(false);

  const initialView = parsed ?? todayLocalParts();
  const [viewYear, setViewYear] = useState(initialView.year);
  const [viewMonth, setViewMonth] = useState(initialView.month);

  const containerRef = useRef<HTMLDivElement>(null);

  const maxParts = useMemo(() => parseValue(maxDate), [maxDate]);
  const maxKey = maxParts
    ? `${maxParts.year}-${pad2(maxParts.month + 1)}-${pad2(maxParts.day)}`
    : null;

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setOpen(false);
    }
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  function commit(next: string) {
    if (!isControlled) setInternalValue(next);
    onChange?.(next);
  }

  function openPopover() {
    if (disabled) return;
    const base = parsed ?? todayLocalParts();
    setViewYear(base.year);
    setViewMonth(base.month);
    setOpen((prev) => !prev);
  }

  function selectDay(day: number) {
    const fallback = parsed ?? todayLocalParts();
    const nextParts = {
      year: viewYear,
      month: viewMonth,
      day,
      hour: parsed ? parsed.hour : mode === 'datetime' ? fallback.hour : 0,
      minute: parsed ? parsed.minute : mode === 'datetime' ? fallback.minute : 0,
    };
    commit(formatOutput(nextParts, mode));
    if (mode === 'date') setOpen(false);
  }

  function updateTime(hour: number, minute: number) {
    const base = parsed ?? { ...todayLocalParts(), year: viewYear, month: viewMonth, day: 1 };
    commit(formatOutput({ ...base, hour, minute }, 'datetime'));
  }

  function applyPreset(kind: 'today' | 'yesterday' | 'month-start' | 'month-end') {
    const now = new Date();
    let target = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate(),
      now.getHours(),
      now.getMinutes(),
    );
    if (kind === 'yesterday') {
      target.setDate(target.getDate() - 1);
    } else if (kind === 'month-start') {
      target = new Date(viewYear, viewMonth, 1, 0, 0);
    } else if (kind === 'month-end') {
      target = new Date(viewYear, viewMonth + 1, 0, 23, 59);
    }
    const next = {
      year: target.getFullYear(),
      month: target.getMonth(),
      day: target.getDate(),
      hour: target.getHours(),
      minute: target.getMinutes(),
    };
    setViewYear(next.year);
    setViewMonth(next.month);
    commit(formatOutput(next, mode));
    if (mode === 'date') setOpen(false);
  }

  function shiftMonth(delta: number) {
    const next = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(next.getFullYear());
    setViewMonth(next.getMonth());
  }

  const calendarCells = useMemo(() => {
    const firstWeekday = new Date(viewYear, viewMonth, 1).getDay();
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const cells: Array<number | null> = [];
    for (let i = 0; i < firstWeekday; i += 1) cells.push(null);
    for (let d = 1; d <= daysInMonth; d += 1) cells.push(d);
    return cells;
  }, [viewYear, viewMonth]);

  const yearOptions = useMemo(() => {
    const currentYear = new Date().getFullYear();
    const minY = Math.min(currentYear - 15, viewYear - 2);
    const maxY = Math.max(currentYear + 2, viewYear + 2);
    const list: number[] = [];
    for (let y = maxY; y >= minY; y -= 1) list.push(y);
    return list;
  }, [viewYear]);

  const today = todayLocalParts();
  const activeHour = parsed?.hour ?? 0;
  const activeMinute = parsed?.minute ?? 0;
  const isPm = activeHour >= 12;
  const hour12 = activeHour % 12 === 0 ? 12 : activeHour % 12;

  const fallbackPlaceholder =
    placeholder ?? (mode === 'datetime' ? 'Select date & time' : 'Select date');

  return (
    <div className="dtp-root" ref={containerRef}>
      {name && <input type="hidden" name={name} value={currentValue} />}
      <div className={`dtp-trigger-wrap ${open ? 'is-open' : ''}`}>
        <button
          type="button"
          className={`dtp-trigger ${parsed ? '' : 'is-placeholder'}`}
          onClick={openPopover}
          disabled={disabled}
          aria-expanded={open}
          aria-haspopup="dialog"
          aria-label={ariaLabel ?? fallbackPlaceholder}
        >
          <DashboardIcon name="calendar" size={15} />
          <span className="dtp-trigger-text">
            {formatDisplay(parsed, mode, fallbackPlaceholder)}
          </span>
        </button>
        {!required && currentValue && !disabled && (
          <button
            type="button"
            className="dtp-clear"
            aria-label="Clear date"
            onClick={() => commit('')}
            title="Clear"
          >
            <DashboardIcon name="close" size={13} />
          </button>
        )}
      </div>

      {open && (
        <div className="dtp-popover panel" role="dialog" aria-label="Choose date">
          <div className="dtp-presets">
            <button type="button" className="dtp-preset-btn" onClick={() => applyPreset('today')}>
              {mode === 'datetime' ? 'Now' : 'Today'}
            </button>
            <button
              type="button"
              className="dtp-preset-btn"
              onClick={() => applyPreset('yesterday')}
            >
              Yesterday
            </button>
            <button
              type="button"
              className="dtp-preset-btn"
              onClick={() => applyPreset('month-start')}
            >
              1st of month
            </button>
            <button
              type="button"
              className="dtp-preset-btn"
              onClick={() => applyPreset('month-end')}
            >
              End of month
            </button>
          </div>

          <div className="dtp-nav">
            <button
              type="button"
              className="dtp-nav-btn"
              onClick={() => shiftMonth(-1)}
              aria-label="Previous month"
            >
              <DashboardIcon name="chevron-left" size={15} />
            </button>
            <div className="dtp-month-year">
              <select
                aria-label="Month"
                value={viewMonth}
                onChange={(e) => setViewMonth(Number(e.target.value))}
              >
                {MONTHS.map((label, idx) => (
                  <option key={label} value={idx}>
                    {label}
                  </option>
                ))}
              </select>
              <select
                aria-label="Year"
                value={viewYear}
                onChange={(e) => setViewYear(Number(e.target.value))}
              >
                {yearOptions.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="button"
              className="dtp-nav-btn"
              onClick={() => shiftMonth(1)}
              aria-label="Next month"
            >
              <DashboardIcon name="chevron-right" size={15} />
            </button>
          </div>

          <div className="dtp-weekdays" aria-hidden="true">
            {WEEKDAYS.map((w) => (
              <span key={w}>{w}</span>
            ))}
          </div>

          <div className="dtp-grid">
            {calendarCells.map((day, idx) => {
              if (day === null) return <span key={`empty-${idx}`} className="dtp-cell-empty" />;
              const cellKey = `${viewYear}-${pad2(viewMonth + 1)}-${pad2(day)}`;
              const isSelected =
                parsed !== null &&
                parsed.year === viewYear &&
                parsed.month === viewMonth &&
                parsed.day === day;
              const isToday =
                today.year === viewYear && today.month === viewMonth && today.day === day;
              const isDisabled = maxKey !== null && cellKey > maxKey;
              return (
                <button
                  key={cellKey}
                  type="button"
                  disabled={isDisabled}
                  className={`dtp-day ${isSelected ? 'is-selected' : ''} ${isToday ? 'is-today' : ''}`}
                  onClick={() => selectDay(day)}
                >
                  {day}
                </button>
              );
            })}
          </div>

          {mode === 'datetime' && (
            <div className="dtp-time-section">
              <div className="dtp-time-row">
                <span className="dtp-time-label">Time</span>
                <div className="dtp-time-controls">
                  <select
                    aria-label="Hour"
                    value={hour12}
                    onChange={(e) => {
                      const next12 = Number(e.target.value);
                      const next24 = isPm ? (next12 === 12 ? 12 : next12 + 12) : next12 % 12;
                      updateTime(next24, activeMinute);
                    }}
                  >
                    {Array.from({ length: 12 }, (_, i) => i + 1).map((h) => (
                      <option key={h} value={h}>
                        {pad2(h)}
                      </option>
                    ))}
                  </select>
                  <span className="dtp-time-sep">:</span>
                  <select
                    aria-label="Minute"
                    value={activeMinute}
                    onChange={(e) => updateTime(activeHour, Number(e.target.value))}
                  >
                    {Array.from({ length: 60 }, (_, m) => m).map((m) => (
                      <option key={m} value={m}>
                        {pad2(m)}
                      </option>
                    ))}
                  </select>
                  <div className="dtp-ampm" role="group" aria-label="AM or PM">
                    <button
                      type="button"
                      className={!isPm ? 'is-active' : ''}
                      onClick={() => updateTime(activeHour % 12, activeMinute)}
                    >
                      AM
                    </button>
                    <button
                      type="button"
                      className={isPm ? 'is-active' : ''}
                      onClick={() =>
                        updateTime(activeHour >= 12 ? activeHour : activeHour + 12, activeMinute)
                      }
                    >
                      PM
                    </button>
                  </div>
                </div>
              </div>
              <div className="dtp-time-quick">
                {[0, 15, 30, 45].map((m) => (
                  <button
                    key={m}
                    type="button"
                    className={`dtp-preset-btn ${activeMinute === m ? 'is-active' : ''}`}
                    onClick={() => updateTime(activeHour, m)}
                  >
                    :{pad2(m)}
                  </button>
                ))}
                <button
                  type="button"
                  className="primary-button dtp-done-btn"
                  onClick={() => setOpen(false)}
                >
                  Done
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
