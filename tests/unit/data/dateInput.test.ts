import { describe, it, expect } from 'vitest';
import {
  applyDateInputMask,
  completePartialDateInput,
  formatDateInput,
  getDateInputOrder,
  parseDateInput,
} from '@/data/dateInput';
import { parseLocalDate } from '@/data/dates';

describe('dateInput utilities', () => {
  it('resolves input order by locale', () => {
    expect(getDateInputOrder('en-US')).toBe('MDY');
    expect(getDateInputOrder('pt-BR')).toBe('DMY');
  });

  it('formats dates according to active locale', () => {
    const date = parseLocalDate('2026-12-08');
    expect(formatDateInput(date, 'en-US')).toBe('12/08/2026');
    expect(formatDateInput(date, 'pt-BR')).toBe('08/12/2026');
  });

  it('auto-inserts slashes while typing sequentially and handles backspace cleanly', () => {
    let text = '';
    text = applyDateInputMask('1', text, 'en-US');
    expect(text).toBe('1');
    text = applyDateInputMask('12', text, 'en-US');
    expect(text).toBe('12/');
    text = applyDateInputMask('12/0', text, 'en-US');
    expect(text).toBe('12/0');
    text = applyDateInputMask('12/08', text, 'en-US');
    expect(text).toBe('12/08/');
    text = applyDateInputMask('12/08/2026', text, 'en-US');
    expect(text).toBe('12/08/2026');

    // Backspacing over trailing slash should not re-insert it
    text = applyDateInputMask('12/08', '12/08/', 'en-US');
    expect(text).toBe('12/08');
    text = applyDateInputMask('12', '12/', 'en-US');
    expect(text).toBe('12');
  });

  it('supports single-digit slash shortcuts and middle-segment editing', () => {
    expect(applyDateInputMask('1/', '1', 'en-US')).toBe('01/');
    expect(applyDateInputMask('01/5/', '01/5', 'en-US')).toBe('01/05/');
    expect(applyDateInputMask('12/0/2026', '12/08/2026', 'en-US')).toBe('12/0/2026');
    expect(applyDateInputMask('12/09/2026', '12/0/2026', 'en-US')).toBe('12/09/2026');
    expect(applyDateInputMask('1208/2026', '12/08/2026', 'en-US')).toBe('12/08/2026');
  });

  it('normalizes pasted ISO dates into the locale format', () => {
    expect(applyDateInputMask('2026-03-15', '', 'en-US')).toBe('03/15/2026');
    expect(applyDateInputMask('2026-03-15', '', 'pt-BR')).toBe('15/03/2026');
  });

  it('validates months, impossible days, leap years, and disabled dates on the fly', () => {
    expect(parseDateInput('', 'en-US').status).toBe('empty');
    expect(parseDateInput('12/0', 'en-US').status).toBe('incomplete');

    // Early invalid month in MDY and DMY
    expect(parseDateInput('13/', 'en-US')).toEqual({ status: 'invalid', error: 'invalidMonth' });
    expect(parseDateInput('15/13/', 'pt-BR')).toEqual({ status: 'invalid', error: 'invalidMonth' });

    // Early impossible day for month
    expect(parseDateInput('02/30', 'en-US')).toEqual({ status: 'invalid', error: 'invalidDay' });
    expect(parseDateInput('31/04', 'pt-BR')).toEqual({ status: 'invalid', error: 'invalidDay' });

    // Non-leap vs leap year validation
    expect(parseDateInput('02/29/2025', 'en-US')).toEqual({ status: 'invalid', error: 'invalidDate' });
    const leap = parseDateInput('02/29/2024', 'en-US');
    expect(leap.status).toBe('valid');

    // Disabled date enforcement
    const cutoff = parseLocalDate('2026-06-01');
    const disabledRes = parseDateInput('05/15/2026', 'en-US', d => d.getTime() < cutoff.getTime());
    expect(disabledRes.status).toBe('disabled');
    if (disabledRes.status === 'disabled') {
      expect(disabledRes.error).toBe('dateUnavailable');
    }

    // Valid DMY parsing
    const brValid = parseDateInput('08/12/2026', 'pt-BR');
    expect(brValid.status).toBe('valid');
    if (brValid.status === 'valid') {
      expect(brValid.date.getFullYear()).toBe(2026);
      expect(brValid.date.getMonth()).toBe(11);
      expect(brValid.date.getDate()).toBe(8);
    }
  });

  it('completes partial day/month inputs with default year and leaves others unchanged', () => {
    expect(completePartialDateInput('03/15', 2026)).toBe('03/15/2026');
    expect(completePartialDateInput('03/15/', 2026)).toBe('03/15/2026');
    expect(completePartialDateInput('3/5', 2026)).toBe('03/05/2026');
    expect(completePartialDateInput('3/05/', 2026)).toBe('03/05/2026');
    expect(completePartialDateInput('15/3', 2026)).toBe('15/03/2026');
    expect(completePartialDateInput(' 04/09 ', 2028)).toBe('04/09/2028');

    // Leaves empty, single-segment, partial-year, and full dates untouched
    expect(completePartialDateInput('', 2026)).toBe('');
    expect(completePartialDateInput('03', 2026)).toBe('03');
    expect(completePartialDateInput('03/', 2026)).toBe('03/');
    expect(completePartialDateInput('03/15/26', 2026)).toBe('03/15/26');
    expect(completePartialDateInput('03/15/202', 2026)).toBe('03/15/202');
    expect(completePartialDateInput('03/15/2025', 2026)).toBe('03/15/2025');
  });
});
