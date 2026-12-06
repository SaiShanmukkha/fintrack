import type { RecurringCadence } from './types';

export function nextOccurrenceDate(
  currentDueDate: Date,
  cadence: RecurringCadence,
  anchorDay = currentDueDate.getUTCDate(),
  anchorMonth = currentDueDate.getUTCMonth(),
): Date {
  if (cadence === 'weekly' || cadence === 'biweekly') {
    const next = new Date(currentDueDate);
    next.setUTCDate(next.getUTCDate() + (cadence === 'weekly' ? 7 : 14));
    return next;
  }

  const currentMonth = currentDueDate.getUTCFullYear() * 12 + currentDueDate.getUTCMonth();
  const monthOffset = cadence === 'monthly' ? 1 : cadence === 'quarterly' ? 3 : 12;
  const targetMonth = cadence === 'yearly' ? anchorMonth : currentMonth + monthOffset;
  const targetYear =
    cadence === 'yearly' ? currentDueDate.getUTCFullYear() + 1 : Math.floor(targetMonth / 12);
  const normalizedMonth = cadence === 'yearly' ? anchorMonth : targetMonth % 12;
  const daysInTargetMonth = new Date(Date.UTC(targetYear, normalizedMonth + 1, 0)).getUTCDate();
  return new Date(Date.UTC(targetYear, normalizedMonth, Math.min(anchorDay, daysInTargetMonth)));
}

export function dateOnly(value: Date): string {
  return value.toISOString().slice(0, 10);
}
