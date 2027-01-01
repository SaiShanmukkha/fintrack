'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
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

function toDateKey(year: number, month: number, day: number): string {
  return `${year}-${pad2(month + 1)}-${pad2(day)}`;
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
  const datePart = toDateKey(parts.year, parts.month, parts.day);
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

  const triggerWrapRef = useRef<HTMLDivElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const [popoverStyle, setPopoverStyle] = useState<{
    top: number;
    left: number;
    width: number;
  } | null>(null);

  const maxParts = useMemo(() => parseValue(maxDate), [maxDate]);
  const maxKey = maxParts ? toDateKey(maxParts.year, maxParts.month, maxParts.day) : null;

  const updatePopoverPosition = useCallback(() => {
    const triggerEl = triggerWrapRef.current;
    if (!triggerEl) return;
    const rect = triggerEl.getBoundingClientRect();
    const popoverWidth = Math.min(324, window.innerWidth - 24);
    const estimatedHeight = mode === 'datetime' ? 415 : 330;
    const spaceBelow = window.innerHeight - rect.bottom - 12;
    const spaceAbove = rect.top - 12;

    let top = rect.bottom + 6;
    if (spaceBelow < estimatedHeight && spaceAbove > spaceBelow) {
      top = Math.max(12, rect.top - estimatedHeight - 6);
    } else if (top + estimatedHeight > window.innerHeight - 12) {
      top = Math.max(12, window.innerHeight - estimatedHeight - 12);
    }

    const left = Math.max(12, Math.min(rect.left, window.innerWidth - popoverWidth - 12));
    setPopoverStyle({ top, left, width: popoverWidth });
  }, [mode]);

  useEffect(() => {
    if (!open) return;
    updatePopoverPosition();

    function onPointerDown(event: MouseEvent) {
      const target = event.target as Node;
      if (triggerWrapRef.current?.contains(target) || popoverRef.current?.contains(target)) {
        return;
      }
      setOpen(false);
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setOpen(false);
    }
    function onReposition() {
      updatePopoverPosition();
    }

    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', onReposition);
    window.addEventListener('scroll', onReposition, true);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', onReposition);
      window.removeEventListener('scroll', onReposition, true);
    };
  }, [open, updatePopoverPosition]);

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
    const nextParts = {
      year: viewYear,
      month: viewMonth,
      day,
      hour: parsed ? parsed.hour : 0,
      minute: parsed ? parsed.minute : 0,
    };
    commit(formatOutput(nextParts, mode));
    if (mode === 'date') setOpen(false);
  }

  function updateTime(hour: number, minute: number) {
    const base = parsed ?? { year: viewYear, month: viewMonth, day: 1, hour: 0, minute: 0 };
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
      target.setHours(0, 0, 0, 0);
    } else if (kind === 'month-start') {
      target = new Date(viewYear, viewMonth, 1, 0, 0);
    } else if (kind === 'month-end') {
      target = new Date(viewYear, viewMonth + 1, 0, 23, 59);
    }
    const targetKey = toDateKey(target.getFullYear(), target.getMonth(), target.getDate());
    if (maxKey && targetKey > maxKey) return;

    const next = {
      year: target.getFullYear(),
      month: target.getMonth(),
      day: target.getDate(),
      hour: mode === 'datetime' ? target.getHours() : 0,
      minute: mode === 'datetime' ? target.getMinutes() : 0,
    };
    setViewYear(next.year);
    setViewMonth(next.month);
    commit(formatOutput(next, mode));
    if (mode === 'date') setOpen(false);
  }

  function commitYearMonth(nextYear: number, nextMonth: number) {
    let clampedYear = nextYear;
    let clampedMonth = nextMonth;
    if (maxParts) {
      if (
        clampedYear > maxParts.year ||
        (clampedYear === maxParts.year && clampedMonth > maxParts.month)
      ) {
        clampedYear = maxParts.year;
        clampedMonth = maxParts.month;
      }
    }
    setViewYear(clampedYear);
    setViewMonth(clampedMonth);

    // Immediately update the selected value when navigating months/years so changing
    // Month or Year in the dropdown is never lost if the user clicks Save right away.
    const daysInNext = new Date(clampedYear, clampedMonth + 1, 0).getDate();
    let nextDay = Math.min(parsed?.day ?? 1, daysInNext);
    if (maxParts && clampedYear === maxParts.year && clampedMonth === maxParts.month) {
      nextDay = Math.min(nextDay, maxParts.day);
    }
    commit(
      formatOutput(
        {
          year: clampedYear,
          month: clampedMonth,
          day: nextDay,
          hour: parsed ? parsed.hour : 0,
          minute: parsed ? parsed.minute : 0,
        },
        mode,
      ),
    );
  }

  function shiftMonth(delta: number) {
    const next = new Date(viewYear, viewMonth + delta, 1);
    if (maxParts && delta > 0) {
      if (
        next.getFullYear() > maxParts.year ||
        (next.getFullYear() === maxParts.year && next.getMonth() > maxParts.month)
      ) {
        return;
      }
    }
    commitYearMonth(next.getFullYear(), next.getMonth());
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
    const maxY = maxParts
      ? Math.max(maxParts.year, viewYear)
      : Math.max(currentYear + 2, viewYear + 2);
    const minY = Math.min(currentYear - 15, viewYear - 2);
    const list: number[] = [];
    for (let y = maxY; y >= minY; y -= 1) list.push(y);
    return list;
  }, [viewYear, maxParts]);

  const today = todayLocalParts();
  const activeHour = parsed?.hour ?? 0;
  const activeMinute = parsed?.minute ?? 0;
  const isPm = activeHour >= 12;
  const hour12 = activeHour % 12 === 0 ? 12 : activeHour % 12;

  const canGoNextMonth =
    !maxParts ||
    viewYear < maxParts.year ||
    (viewYear === maxParts.year && viewMonth < maxParts.month);

  const monthStartDisabled = maxKey !== null && toDateKey(viewYear, viewMonth, 1) > maxKey;
  const monthEndDay = new Date(viewYear, viewMonth + 1, 0).getDate();
  const monthEndDisabled = maxKey !== null && toDateKey(viewYear, viewMonth, monthEndDay) > maxKey;

  const fallbackPlaceholder =
    placeholder ?? (mode === 'datetime' ? 'Select date & time' : 'Select date');

  const popoverNode =
    open && popoverStyle && typeof document !== 'undefined'
      ? createPortal(
          <div
            ref={popoverRef}
            className="dtp-popover panel"
            role="dialog"
            aria-label="Choose date"
            style={{
              top: `${popoverStyle.top}px`,
              left: `${popoverStyle.left}px`,
              width: `${popoverStyle.width}px`,
            }}
          >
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
                disabled={monthStartDisabled}
                onClick={() => applyPreset('month-start')}
              >
                1st
              </button>
              <button
                type="button"
                className="dtp-preset-btn"
                disabled={monthEndDisabled}
                onClick={() => applyPreset('month-end')}
              >
                Month end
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
                  onChange={(e) => commitYearMonth(viewYear, Number(e.target.value))}
                >
                  {MONTHS.map((label, idx) => {
                    const monthDisabled =
                      maxParts !== null && viewYear === maxParts.year && idx > maxParts.month;
                    return (
                      <option key={label} value={idx} disabled={monthDisabled}>
                        {label}
                      </option>
                    );
                  })}
                </select>
                <select
                  aria-label="Year"
                  value={viewYear}
                  onChange={(e) => commitYearMonth(Number(e.target.value), viewMonth)}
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
                disabled={!canGoNextMonth}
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
                const cellKey = toDateKey(viewYear, viewMonth, day);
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
          </div>,
          document.body,
        )
      : null;

  return (
    <div className="dtp-root">
      {name && <input type="hidden" name={name} value={currentValue} />}
      <div ref={triggerWrapRef} className={`dtp-trigger-wrap ${open ? 'is-open' : ''}`}>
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
      {popoverNode}
    </div>
  );
}
