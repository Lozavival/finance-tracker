import { type CashMovement } from '@/data/ledger';
import { formatShort } from '@/data/dates';
import { type SupportedCurrency } from '@/i18n/types';
import { useI18n } from '@/i18n';

export function UpcomingList({
  upcoming,
  currentBalance,
  variant,
  currency,
}: {
  upcoming: CashMovement[];
  currentBalance: number;
  variant: 'compact' | 'full';
  currency?: SupportedCurrency;
}) {
  const { t, formatCents, locale, currency: defaultCurrency } = useI18n();
  const activeCurrency = currency ?? defaultCurrency;

  if (upcoming.length === 0)
    return <div className="text-muted-foreground text-sm">{t('accounts.noUpcomingItems')}</div>;

  const items = variant === 'compact' ? upcoming.slice(0, 3) : upcoming;
  let runningBalance = currentBalance;

  return (
    <div className="space-y-2">
      {items.map(m => {
        runningBalance += m.amount;
        const dateStr = formatShort(m.date, locale);

        if (variant === 'compact') {
          return (
            <div
              key={m.id}
              className="flex justify-between items-center text-sm py-1 border-b border-border/50 last:border-0 gap-3"
            >
              <div className="flex items-center gap-2 min-w-0 flex-1">
                <span className="text-muted-foreground shrink-0 whitespace-nowrap">{dateStr}</span>
                <span className="text-foreground truncate">{m.description}</span>
                {m.isEstimate && (
                  <span className="text-[10px] px-1 bg-theme-cyan/20 text-theme-cyan rounded shrink-0">
                    {t('accounts.est')}
                  </span>
                )}
              </div>
              <span
                className={`shrink-0 whitespace-nowrap tabular-nums ${
                  m.amount > 0 ? 'text-theme-green' : 'text-theme-red'
                }`}
              >
                {m.amount > 0 ? '+' : '−'}
                {formatCents(Math.abs(m.amount), activeCurrency)}
              </span>
            </div>
          );
        }

        return (
          <div
            key={m.id}
            className="flex justify-between items-center text-sm py-2 border-b border-border/50 last:border-0 hover:bg-foreground/5 px-2 -mx-2 rounded-md transition-colors gap-4"
          >
            <div className="flex items-center gap-4 min-w-0 flex-1">
              <span className="text-muted-foreground shrink-0 whitespace-nowrap">{dateStr}</span>
              <div className="min-w-0 flex-1">
                <div className="text-foreground flex items-center gap-2">
                  <span className="truncate">{m.description}</span>
                  {m.isEstimate && (
                    <span className="text-[10px] px-1 bg-theme-cyan/20 text-theme-cyan rounded shrink-0">
                      {t('accounts.est')}
                    </span>
                  )}
                </div>
              </div>
            </div>
            <div className="text-right shrink-0">
              <div className={`tabular-nums ${m.amount > 0 ? 'text-theme-green' : 'text-theme-red'}`}>
                {m.amount > 0 ? '+' : '−'}
                {formatCents(Math.abs(m.amount), activeCurrency)}
              </div>
              <div className="text-xs text-muted-foreground tabular-nums mt-0.5">
                {formatCents(runningBalance, activeCurrency)}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
