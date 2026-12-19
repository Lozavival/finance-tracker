import { type RecurrenceFrequency, normalizeRecurrenceInterval } from '@/data/recurring';
import type { TranslationKey, TranslationParams } from '@/i18n';

type TranslateFn = (key: TranslationKey, params?: TranslationParams) => string;

export function getFrequencyUnitLabel(t: TranslateFn, frequency: RecurrenceFrequency, interval: number): string {
  const plural = normalizeRecurrenceInterval(interval) !== 1;
  switch (frequency) {
    case 'daily':
      return t(plural ? 'transactions.unitDays' : 'transactions.unitDay');
    case 'weekly':
      return t(plural ? 'transactions.unitWeeks' : 'transactions.unitWeek');
    case 'yearly':
      return t(plural ? 'transactions.unitYears' : 'transactions.unitYear');
    case 'monthly':
    default:
      return t(plural ? 'transactions.unitMonths' : 'transactions.unitMonth');
  }
}

export function formatRecurringCadence(t: TranslateFn, frequency: RecurrenceFrequency, interval?: number): string {
  const safeInterval = normalizeRecurrenceInterval(interval);
  if (safeInterval === 1) {
    switch (frequency) {
      case 'daily':
        return t('transactions.freqDaily');
      case 'weekly':
        return t('transactions.freqWeekly');
      case 'yearly':
        return t('transactions.freqYearly');
      case 'monthly':
      default:
        return t('transactions.freqMonthly');
    }
  }
  return t('transactions.cadenceEvery', {
    interval: safeInterval,
    unit: getFrequencyUnitLabel(t, frequency, safeInterval),
  });
}

export function formatRecurringPerUnit(t: TranslateFn, frequency: RecurrenceFrequency, interval?: number): string {
  const safeInterval = normalizeRecurrenceInterval(interval);
  if (safeInterval === 1) {
    switch (frequency) {
      case 'daily':
        return t('transactions.perDay');
      case 'weekly':
        return t('transactions.perWeek');
      case 'yearly':
        return t('transactions.perYear');
      case 'monthly':
      default:
        return t('transactions.perMonth');
    }
  }
  return t('transactions.perInterval', {
    interval: safeInterval,
    unit: getFrequencyUnitLabel(t, frequency, safeInterval),
  });
}
