export function parseLocalDate(dateStr: string): Date {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    throw new RangeError(`Invalid local date string: "${dateStr}". Expected YYYY-MM-DD.`);
  }
  const [y, m, d] = dateStr.split('-').map(Number);
  const date = new Date(y, m - 1, d, 0, 0, 0, 0);
  if (Number.isNaN(date.getTime()) || date.getFullYear() !== y || date.getMonth() !== m - 1 || date.getDate() !== d) {
    throw new RangeError(`Invalid local date values: "${dateStr}".`);
  }
  return date;
}

export function toLocalDateString(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getToday(): Date {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0);
}

export function isBefore(a: Date, b: Date): boolean {
  return a.getTime() < b.getTime();
}

export function isAfter(a: Date, b: Date): boolean {
  return a.getTime() > b.getTime();
}

export function isSameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

export function isBetween(date: Date, start: Date, end: Date): boolean {
  return date.getTime() >= start.getTime() && date.getTime() <= end.getTime();
}

export function addDays(date: Date, days: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days, 0, 0, 0, 0);
}

/** Whole calendar days from `from` to `to`, immune to DST hour length changes. */
export function diffCalendarDays(from: Date, to: Date): number {
  const fromUtc = Date.UTC(from.getFullYear(), from.getMonth(), from.getDate());
  const toUtc = Date.UTC(to.getFullYear(), to.getMonth(), to.getDate());
  return Math.round((toUtc - fromUtc) / 86_400_000);
}

export function addMonthsClamped(date: Date, months: number): Date {
  const d = new Date(date);
  const targetMonth = d.getMonth() + months;
  d.setMonth(targetMonth);
  // Handle month overflow clamping (e.g., Jan 31 + 1 mo -> Feb 28)
  if (d.getMonth() !== ((targetMonth % 12) + 12) % 12) {
    d.setDate(0);
  }
  return d;
}

export function addYearsClamped(date: Date, years: number): Date {
  return addMonthsClamped(date, years * 12);
}

function formatDateSafe(date: Date, locale: string, options: Intl.DateTimeFormatOptions): string {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) {
    return '';
  }
  try {
    return new Intl.DateTimeFormat(locale, options).format(date);
  } catch {
    return '';
  }
}

export function formatShort(date: Date, locale = 'en-US'): string {
  return formatDateSafe(date, locale, { month: 'short', day: 'numeric' });
}

export function formatRowDate(date: Date, locale = 'en-US'): string {
  return formatDateSafe(date, locale, { weekday: 'short', month: 'short', day: 'numeric' });
}

export function formatMonthYear(date: Date, locale = 'en-US'): string {
  return formatDateSafe(date, locale, { month: 'long', year: 'numeric' });
}

export function formatFull(date: Date, locale = 'en-US'): string {
  return formatDateSafe(date, locale, { month: 'short', day: 'numeric', year: 'numeric' });
}

export type UpcomingPeriodType =
  { kind: 'preset'; days: number } | { kind: 'end-of-month' } | { kind: 'all' } | { kind: 'custom'; until: Date };

export function resolveUpcomingHorizon(period: UpcomingPeriodType, today: Date): Date {
  if (period.kind === 'all') return addMonthsClamped(today, 120);
  if (period.kind === 'custom') return period.until || addMonthsClamped(today, 120);
  if (period.kind === 'end-of-month') {
    const y = today.getFullYear();
    const m = today.getMonth() + 1;
    const lastDay = new Date(y, m, 0).getDate();
    return new Date(y, m - 1, lastDay, 0, 0, 0, 0);
  }
  return addDays(today, period.days);
}
