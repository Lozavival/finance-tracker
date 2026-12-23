export type DateInputOrder = 'MDY' | 'DMY';

export type DateInputErrorCode = 'invalidMonth' | 'invalidDay' | 'invalidDate' | 'invalidFormat' | 'dateUnavailable';

export type DateInputParseResult =
  | { status: 'empty' }
  | { status: 'incomplete' }
  | { status: 'invalid'; error: DateInputErrorCode }
  | { status: 'disabled'; date: Date; error: 'dateUnavailable' }
  | { status: 'valid'; date: Date };

const MIN_YEAR = 1900;
const MAX_YEAR = 2100;

export function getDateInputOrder(locale = 'en-US'): DateInputOrder {
  return locale.toLowerCase().startsWith('en-us') ? 'MDY' : 'DMY';
}

export function formatDateInput(date: Date, locale = 'en-US'): string {
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  const y = String(date.getFullYear()).padStart(4, '0');
  return getDateInputOrder(locale) === 'MDY' ? `${m}/${d}/${y}` : `${d}/${m}/${y}`;
}

export function normalizeCalendarDate(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate(), 0, 0, 0, 0);
}

/**
 * Completes a partial day/month input (e.g., `03/15`, `03/15/`, `3/5`) by
 * zero-padding both segments and appending `defaultYear` (defaults to the
 * current calendar year). Leaves empty strings, single-segment inputs,
 * partial years, and already-complete dates unchanged.
 */
export function completePartialDateInput(text: string, defaultYear?: number): string {
  const trimmed = text.trim();
  const match = /^(\d{1,2})\/(\d{1,2})\/?$/.exec(trimmed);
  if (!match) return text;
  const seg0 = match[1].padStart(2, '0');
  const seg1 = match[2].padStart(2, '0');
  const year = String(defaultYear ?? new Date().getFullYear()).padStart(4, '0');
  return `${seg0}/${seg1}/${year}`;
}

/**
 * Applies a single-field slash-delimited mask (`MM/DD/YYYY` or `DD/MM/YYYY`)
 * while preserving middle-segment edits, backspace deletion across slashes,
 * single-digit slash shortcuts (`1/5/` -> `01/05/`), and pasted ISO dates.
 */
export function applyDateInputMask(raw: string, prevValue: string, locale = 'en-US'): string {
  if (!raw) return '';

  const trimmed = raw.trim();
  const isoMatch = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(trimmed);
  if (isoMatch) {
    const [, y, m, d] = isoMatch;
    const mm = m.padStart(2, '0');
    const dd = d.padStart(2, '0');
    return getDateInputOrder(locale) === 'MDY' ? `${mm}/${dd}/${y}` : `${dd}/${mm}/${y}`;
  }

  const cleaned = raw.replace(/[^\d/]/g, '');
  if (!cleaned) return '';

  const isAdding = raw.length > prevValue.length;

  if (cleaned.includes('/')) {
    const parts = cleaned.split('/');

    // Re-mask raw digits if the first slash was deleted (e.g. `1208/2026` -> `12/08/2026`)
    if (parts.length === 2 && (parts[0] ?? '').length > 2) {
      const allDigits = cleaned.replace(/\//g, '').slice(0, 8);
      if (allDigits.length <= 4) {
        return `${allDigits.slice(0, 2)}/${allDigits.slice(2)}`;
      }
      return `${allDigits.slice(0, 2)}/${allDigits.slice(2, 4)}/${allDigits.slice(4, 8)}`;
    }

    let seg0 = (parts[0] ?? '').slice(0, 2);
    let seg1 = (parts[1] ?? '').slice(0, 2);
    let seg2 = (parts[2] ?? '').slice(0, 4);

    // Handle overflow from segment 1 into segment 2 if second slash was removed
    if (parts.length === 2 && (parts[1] ?? '').length > 2) {
      seg1 = parts[1].slice(0, 2);
      seg2 = parts[1].slice(2, 6);
    }

    // Pad single-digit segment when user explicitly typed `/` (e.g., `1/` -> `01/`)
    if (isAdding && parts.length === 2 && parts[1] === '' && seg0.length === 1 && !prevValue.includes('/')) {
      seg0 = seg0.padStart(2, '0');
    }
    if (isAdding && parts.length === 3 && parts[2] === '' && seg1.length === 1 && prevValue.split('/').length === 2) {
      seg1 = seg1.padStart(2, '0');
    }

    if (parts.length >= 3 || seg2.length > 0) {
      return `${seg0}/${seg1}/${seg2}`;
    }

    if (isAdding && seg1.length === 2 && prevValue.split('/').length < 3) {
      return `${seg0}/${seg1}/`;
    }

    return `${seg0}/${seg1}`;
  }

  const digits = cleaned.slice(0, 8);
  if (digits.length <= 1) return digits;
  if (digits.length === 2) {
    return isAdding ? `${digits}/` : digits;
  }
  if (digits.length <= 4) {
    if (digits.length === 4 && isAdding) {
      return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/`;
    }
    return `${digits.slice(0, 2)}/${digits.slice(2)}`;
  }
  return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4, 8)}`;
}

/**
 * Validates and parses a masked date string in real time, catching invalid
 * months, impossible days (e.g., Feb 30 or non-leap Feb 29), and disabled dates
 * as soon as the relevant digits are available.
 */
export function parseDateInput(
  text: string,
  locale = 'en-US',
  isDisabled?: (date: Date) => boolean,
): DateInputParseResult {
  const trimmed = text.trim();
  if (!trimmed) {
    return { status: 'empty' };
  }

  if (/[^\d/]/.test(trimmed)) {
    return { status: 'invalid', error: 'invalidFormat' };
  }

  const parts = trimmed.split('/');
  if (parts.length > 3) {
    return { status: 'invalid', error: 'invalidFormat' };
  }

  const order = getDateInputOrder(locale);
  const monthStr = order === 'MDY' ? parts[0] : parts[1];
  const dayStr = order === 'MDY' ? parts[1] : parts[0];
  const yearStr = parts[2];

  // Early segment-level validation while typing
  if (monthStr !== undefined && monthStr.length === 2) {
    const m = Number(monthStr);
    if (m < 1 || m > 12) {
      return { status: 'invalid', error: 'invalidMonth' };
    }
  }

  if (dayStr !== undefined && dayStr.length === 2) {
    const d = Number(dayStr);
    if (d < 1 || d > 31) {
      return { status: 'invalid', error: 'invalidDay' };
    }
  }

  // Check month-specific max day (using leap year 2024 before year is complete)
  if (monthStr && dayStr && dayStr.length === 2 && (monthStr.length === 2 || parts.length >= 2)) {
    const m = Number(monthStr);
    const d = Number(dayStr);
    if (m >= 1 && m <= 12) {
      const maxDaysInMonth = new Date(2024, m, 0).getDate();
      if (d < 1 || d > maxDaysInMonth) {
        return { status: 'invalid', error: 'invalidDay' };
      }
    }
  }

  if (
    parts.length !== 3 ||
    !monthStr ||
    !dayStr ||
    !yearStr ||
    monthStr.length > 2 ||
    dayStr.length > 2 ||
    yearStr.length !== 4
  ) {
    return { status: 'incomplete' };
  }

  const m = Number(monthStr);
  const d = Number(dayStr);
  const y = Number(yearStr);

  if (m < 1 || m > 12) {
    return { status: 'invalid', error: 'invalidMonth' };
  }

  if (y < MIN_YEAR || y > MAX_YEAR) {
    return { status: 'invalid', error: 'invalidDate' };
  }

  const candidate = new Date(y, m - 1, d, 0, 0, 0, 0);
  if (
    Number.isNaN(candidate.getTime()) ||
    candidate.getFullYear() !== y ||
    candidate.getMonth() !== m - 1 ||
    candidate.getDate() !== d
  ) {
    return { status: 'invalid', error: 'invalidDate' };
  }

  if (isDisabled?.(candidate)) {
    return { status: 'disabled', date: candidate, error: 'dateUnavailable' };
  }

  return { status: 'valid', date: candidate };
}
