import { Repeat } from 'lucide-react';
import { Switch } from '@/components/primitives/switch';
import { Label } from '@/components/primitives/label';
import { Input } from '@/components/primitives/input';
import { Button } from '@/components/primitives/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/primitives/select';
import { DateField, type DateFieldValidationState } from '@/components/shared/DateField';
import { getFrequencyUnitLabel } from '@/components/shared/recurringLabels';
import { cn } from '@/lib/utils';
import { useI18n } from '@/i18n';
import {
  MAX_RECURRENCE_INTERVAL,
  MAX_RECURRING_COUNT,
  RECURRENCE_FREQUENCIES,
  type RecurrenceFrequency,
  type RecurrenceLimit,
} from '@/data/recurring';

export type RecurringFieldProps = {
  isRecurring: boolean;
  onRecurringChange: (recurring: boolean) => void;
  frequency: RecurrenceFrequency;
  onFrequencyChange: (frequency: RecurrenceFrequency) => void;
  interval: number | '';
  onIntervalChange: (interval: number | '') => void;
  limitKind: RecurrenceLimit['kind'];
  onLimitKindChange: (kind: RecurrenceLimit['kind']) => void;
  count: number | '';
  onCountChange: (count: number | '') => void;
  untilDate?: Date;
  onUntilDateChange: (date: Date | undefined) => void;
  onUntilValidationChange?: (state: DateFieldValidationState) => void;
  minUntilDate?: Date;
  intervalError?: string;
  countError?: string;
  untilError?: string;
  untilHint?: string;
  disabled?: boolean;
};

export function RecurringField({
  isRecurring,
  onRecurringChange,
  frequency,
  onFrequencyChange,
  interval,
  onIntervalChange,
  limitKind,
  onLimitKindChange,
  count,
  onCountChange,
  untilDate,
  onUntilDateChange,
  onUntilValidationChange,
  minUntilDate,
  intervalError,
  countError,
  untilError,
  untilHint,
  disabled,
}: RecurringFieldProps) {
  const { t } = useI18n();
  const displayInterval = typeof interval === 'number' ? interval : 1;

  return (
    <div className="sm:col-span-2 rounded-xl border border-border/80 bg-foreground/5 p-4 space-y-3">
      <div className="flex items-center justify-between gap-3">
        <div className="space-y-0.5 min-w-0">
          <Label
            htmlFor="tx-repeat-monthly"
            className={cn(
              'text-sm font-medium text-foreground flex items-center gap-2',
              disabled ? 'cursor-not-allowed opacity-70' : 'cursor-pointer',
            )}
          >
            <Repeat className="w-4 h-4 text-theme-cyan shrink-0" />
            <span>{t('transactions.repeatMonthly')}</span>
          </Label>
          <p className="text-xs text-muted-foreground">{t('transactions.repeatMonthlyDesc')}</p>
        </div>
        <Switch id="tx-repeat-monthly" checked={isRecurring} onCheckedChange={onRecurringChange} disabled={disabled} />
      </div>

      {isRecurring && (
        <div className="pt-3 border-t border-border/50 space-y-3">
          {/* Repeat every [interval] [frequency] */}
          <div className="space-y-1.5">
            <Label htmlFor="recurring-interval" className="text-xs text-muted-foreground">
              {t('transactions.repeatEvery')}
            </Label>
            <div className="flex items-center gap-2">
              <Input
                id="recurring-interval"
                type="number"
                min={1}
                max={MAX_RECURRENCE_INTERVAL}
                step={1}
                value={interval}
                onChange={e => {
                  const raw = e.target.value;
                  if (raw === '') {
                    onIntervalChange('');
                    return;
                  }
                  const val = Number(raw);
                  if (Number.isFinite(val)) onIntervalChange(val);
                }}
                aria-invalid={Boolean(intervalError)}
                aria-describedby={intervalError ? 'recurring-interval-error' : undefined}
                className="h-9 w-20 border-border bg-foreground/5 text-foreground tabular-nums"
              />
              <Select value={frequency} onValueChange={val => onFrequencyChange(val as RecurrenceFrequency)}>
                <SelectTrigger
                  id="recurring-frequency"
                  aria-label={t('transactions.recurrenceUnit')}
                  className="h-9 flex-1 border-border bg-foreground/5 text-foreground capitalize"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="border-border bg-popover text-popover-foreground">
                  {RECURRENCE_FREQUENCIES.map(freq => (
                    <SelectItem key={freq} value={freq} className="capitalize">
                      {getFrequencyUnitLabel(t, freq, displayInterval)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {intervalError && (
              <div id="recurring-interval-error" role="alert" className="text-destructive text-sm">
                {intervalError}
              </div>
            )}
          </div>

          {/* Duration selector */}
          <div className="space-y-1.5">
            <Label className="text-xs text-muted-foreground">{t('transactions.duration')}</Label>
            <div className="grid grid-cols-3 gap-2">
              {(['infinite', 'until', 'count'] as const).map(kind => {
                const label =
                  kind === 'infinite'
                    ? t('transactions.ongoing')
                    : kind === 'until'
                      ? t('transactions.onDate')
                      : t('transactions.fixedCount');
                return (
                  <Button
                    key={kind}
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => onLimitKindChange(kind)}
                    className={cn(
                      'h-8 text-xs transition-all px-2',
                      limitKind === kind
                        ? 'bg-theme-cyan/20 border-theme-cyan/40 text-theme-cyan font-medium hover:bg-theme-cyan/25 hover:text-theme-cyan'
                        : 'border-border bg-foreground/5 text-muted-foreground hover:bg-foreground/10 hover:text-foreground',
                    )}
                  >
                    {label}
                  </Button>
                );
              })}
            </div>
          </div>

          {limitKind === 'count' && (
            <div className="space-y-1.5">
              <Label htmlFor="recurring-count" className="text-xs text-muted-foreground">
                {t('transactions.numberOfOccurrences')}
              </Label>
              <Input
                id="recurring-count"
                type="number"
                min={1}
                max={MAX_RECURRING_COUNT}
                step={1}
                value={count}
                onChange={e => {
                  const raw = e.target.value;
                  if (raw === '') {
                    onCountChange('');
                    return;
                  }
                  const val = Number(raw);
                  if (Number.isFinite(val)) onCountChange(val);
                }}
                aria-invalid={Boolean(countError)}
                aria-describedby={countError ? 'recurring-count-error' : undefined}
                className="h-9 border-border bg-foreground/5 text-foreground tabular-nums"
              />
              {countError && (
                <div id="recurring-count-error" role="alert" className="text-destructive text-sm">
                  {countError}
                </div>
              )}
            </div>
          )}

          {limitKind === 'until' && (
            <div className="space-y-1.5">
              <Label htmlFor="recurring-until" className="text-xs text-muted-foreground">
                {t('transactions.recurringEndDate')}
              </Label>
              <DateField
                id="recurring-until"
                value={untilDate}
                onChange={nextDate => onUntilDateChange(nextDate)}
                onValidationChange={onUntilValidationChange}
                placeholder=""
                minDate={minUntilDate}
                hasError={Boolean(untilError)}
                className="h-9"
              />
              {untilError && (
                <div id="recurring-until-error" role="alert" className="text-destructive text-sm">
                  {untilError}
                </div>
              )}
              {!untilError && untilHint && <div className="text-xs text-theme-orange">{untilHint}</div>}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
