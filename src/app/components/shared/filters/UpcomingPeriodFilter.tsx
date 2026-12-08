import { useState } from 'react';
import { FilterChip } from './FilterChip';
import { FilterPanel } from './FilterPanel';
import { DateField, type DateFieldValidationState } from '@/components/shared/DateField';
import { Button } from '@/components/primitives/button';
import { type UpcomingPeriodType } from '@/data/dates';
import { useI18n } from '@/i18n';

const UPCOMING_PRESETS = [7, 15, 30] as const;

export type UpcomingPeriodFilterProps = {
  value: UpcomingPeriodType;
  onChange: (value: UpcomingPeriodType) => void;
  defaultValue?: UpcomingPeriodType;
};

const DEFAULT_UPCOMING_PERIOD: UpcomingPeriodType = { kind: 'end-of-month' };

export function UpcomingPeriodFilter({
  value,
  onChange,
  defaultValue = DEFAULT_UPCOMING_PERIOD,
}: UpcomingPeriodFilterProps) {
  const { t, formatDate } = useI18n();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<UpcomingPeriodType>(value);
  const [untilState, setUntilState] = useState<DateFieldValidationState>({
    isValid: value.kind === 'custom' && Boolean(value.until),
    status: value.kind === 'custom' && value.until ? 'valid' : 'empty',
    error: null,
  });

  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen);
    if (nextOpen) {
      setDraft(value);
    }
  };

  const isDefault =
    value.kind === defaultValue.kind &&
    (value.kind !== 'preset' || value.days === (defaultValue as { kind: 'preset'; days: number }).days);
  const active = !isDefault;

  let label = t('transactions.upcomingAll');
  if (value.kind === 'preset') {
    label = t('transactions.upcomingNextDays', { days: String(value.days) });
  } else if (value.kind === 'end-of-month') {
    label = t('transactions.upcomingEndOfMonth');
  } else if (value.kind === 'custom') {
    label = value.until
      ? t('transactions.upcomingUntil', { date: formatDate(value.until) })
      : t('transactions.upcomingCustomDate');
  }

  const applyDisabled = draft.kind === 'custom' && (!draft.until || !untilState.isValid);

  return (
    <FilterPanel
      open={open}
      onOpenChange={handleOpenChange}
      title={t('transactions.upcoming')}
      trigger={<FilterChip active={active} label={label} />}
      applyDisabled={applyDisabled}
      onApply={() => onChange(draft)}
      onClear={() => onChange(defaultValue)}
    >
      <div className="flex gap-2 mb-6">
        {UPCOMING_PRESETS.map(days => (
          <Button
            key={days}
            variant="outline"
            size="sm"
            onClick={() => setDraft({ kind: 'preset', days })}
            className={`rounded-full flex-1 border-border bg-foreground/5 hover:bg-foreground/10 ${
              draft.kind === 'preset' && draft.days === days
                ? 'border-theme-cyan/40 bg-theme-cyan/10 text-theme-cyan hover:bg-theme-cyan/20'
                : 'text-foreground'
            }`}
          >
            {t('transactions.periodDays', { days: String(days) })}
          </Button>
        ))}
      </div>

      <div className="flex gap-2 mb-4">
        <Button
          variant="outline"
          size="sm"
          onClick={() => setDraft({ kind: 'end-of-month' })}
          className={`rounded-full flex-1 border-border bg-foreground/5 hover:bg-foreground/10 ${
            draft.kind === 'end-of-month'
              ? 'border-theme-cyan/40 bg-theme-cyan/10 text-theme-cyan hover:bg-theme-cyan/20'
              : 'text-foreground'
          }`}
        >
          {t('transactions.upcomingEndOfMonth')}
        </Button>
        <Button
          variant="outline"
          size="sm"
          onClick={() => setDraft({ kind: 'all' })}
          className={`rounded-full flex-1 border-border bg-foreground/5 hover:bg-foreground/10 ${
            draft.kind === 'all'
              ? 'border-theme-cyan/40 bg-theme-cyan/10 text-theme-cyan hover:bg-theme-cyan/20'
              : 'text-foreground'
          }`}
        >
          {t('transactions.upcomingAll')}
        </Button>
      </div>

      <div className="space-y-3">
        <div className="text-sm font-medium text-foreground">{t('transactions.upcomingCustomDate')}</div>
        <div className="space-y-2">
          <DateField
            placeholder={t('transactions.upcomingUntilDate')}
            value={draft.kind === 'custom' ? draft.until : undefined}
            onChange={date =>
              setDraft({
                kind: 'custom',
                until: date,
              })
            }
            onValidationChange={setUntilState}
          />
        </div>
      </div>
    </FilterPanel>
  );
}

export type { UpcomingPeriodType };
