import { Label } from '@/components/primitives/label';
import { Input } from '@/components/primitives/input';
import { MAX_INSTALLMENTS, splitInstallmentValues } from '@/data/installments';
import { useI18n, type SupportedCurrency } from '@/i18n';

export type InstallmentsFieldProps = {
  value: number | '';
  onChange: (value: number | '') => void;
  totalValue: number;
  currency?: SupportedCurrency;
  error?: string;
};

export function InstallmentsField({ value, onChange, totalValue, currency, error }: InstallmentsFieldProps) {
  const { t, formatCents } = useI18n();
  const isPreviewableCount =
    typeof value === 'number' && Number.isInteger(value) && value >= 2 && value <= MAX_INSTALLMENTS;
  const safeTotal = Number.isFinite(totalValue) ? totalValue : 0;
  const parts = isPreviewableCount ? splitInstallmentValues(safeTotal, value) : null;
  const first = parts ? parts[0] || 0 : 0;
  const rest = parts ? parts[1] || 0 : 0;

  const preview =
    !isPreviewableCount || !parts
      ? null
      : first === rest
        ? `${value} × ${formatCents(first, currency)}`
        : `1 × ${formatCents(first, currency)} + ${value - 1} × ${formatCents(rest, currency)}`;

  return (
    <div className="space-y-2">
      <Label htmlFor="transaction-installments" className="text-foreground">
        {t('dialogs.transaction.installmentsLabel')}
      </Label>
      <Input
        id="transaction-installments"
        type="number"
        min={1}
        max={MAX_INSTALLMENTS}
        step={1}
        value={value}
        onChange={e => {
          const raw = e.target.value;
          if (raw === '') {
            onChange('');
            return;
          }
          const val = Number(raw);
          if (Number.isFinite(val)) onChange(val);
        }}
        aria-invalid={Boolean(error)}
        className="h-11 border-border bg-foreground/5 text-foreground placeholder:text-muted-foreground"
      />
      {error && <div className="text-destructive text-sm">{error}</div>}
      {preview && !error && <div className="text-muted-foreground text-sm">{preview}</div>}
    </div>
  );
}
