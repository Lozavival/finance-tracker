import { ArrowDownLeft, ArrowLeftRight, ArrowUpRight } from 'lucide-react';
import { ToggleGroup, ToggleGroupItem } from '@/components/primitives/toggle-group';
import { Label } from '@/components/primitives/label';
import { useI18n } from '@/i18n';

export type DialogMode = 'income' | 'expense' | 'transfer';

type DirectionToggleProps = {
  value: DialogMode;
  onChange: (value: DialogMode) => void;
  disableTransfer?: boolean;
};

const DIRECTION_OPTIONS = [
  {
    value: 'income',
    labelKey: 'transactions.directionIncome',
    icon: ArrowDownLeft,
    activeClass: 'data-[state=on]:text-theme-green',
  },
  {
    value: 'expense',
    labelKey: 'transactions.directionExpense',
    icon: ArrowUpRight,
    activeClass: 'data-[state=on]:text-theme-red',
  },
  {
    value: 'transfer',
    labelKey: 'transactions.directionTransfer',
    icon: ArrowLeftRight,
    activeClass: 'data-[state=on]:text-theme-cyan',
  },
] as const;

export function DirectionToggle({ value, onChange, disableTransfer }: DirectionToggleProps) {
  const { t } = useI18n();

  return (
    <div className="space-y-2">
      <Label className="text-muted-foreground">{t('transactions.directionLabel')}</Label>
      <ToggleGroup
        type="single"
        value={value}
        onValueChange={nextValue => {
          if (nextValue && !(disableTransfer && nextValue === 'transfer')) {
            onChange(nextValue as DialogMode);
          }
        }}
        aria-label={t('transactions.directionLabel')}
        className="w-full rounded-xl border border-border bg-muted/40 p-1"
      >
        {DIRECTION_OPTIONS.map(({ value: optionValue, labelKey, icon: Icon, activeClass }) => {
          const label = t(labelKey);
          const isDisabled = Boolean(disableTransfer && optionValue === 'transfer');
          return (
            <ToggleGroupItem
              key={optionValue}
              value={optionValue}
              disabled={isDisabled}
              aria-label={label}
              className={`h-11 gap-1 rounded-lg px-1.5 text-xs text-muted-foreground transition-all data-[state=on]:bg-background data-[state=on]:shadow-sm sm:gap-2 sm:px-2 sm:text-sm ${activeClass}`}
            >
              <Icon className="size-3.5 shrink-0 sm:size-4" />
              <span className="truncate">{label}</span>
            </ToggleGroupItem>
          );
        })}
      </ToggleGroup>
    </div>
  );
}
