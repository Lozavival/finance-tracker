import { Card } from '@/components/primitives/card';
import { useI18n } from '@/i18n';
import { type SupportedCurrency } from '@/i18n/types';

export type ForecastTotals = {
  current: number;
  upcomingIn: number;
  upcomingOut: number;
  projected: number;
};

export type CurrencyForecastBreakdown = {
  currency: SupportedCurrency;
  totals: ForecastTotals;
};

export type AccountForecastStripProps = {
  balanceLabel: string;
} & (
  | {
      primary: {
        currency: SupportedCurrency;
        totals: ForecastTotals;
      };
      breakdowns?: CurrencyForecastBreakdown[];
    }
  | {
      primary?: undefined;
      breakdowns: CurrencyForecastBreakdown[];
    }
);

const CARDS: Array<{
  key: keyof ForecastTotals;
  labelKey?: 'accounts.upcomingIn' | 'accounts.upcomingOut' | 'accounts.projected';
  prefix: string;
  valueColor: string;
  cardClass: string;
  labelClass: string;
}> = [
  {
    key: 'current',
    prefix: '',
    valueColor: 'text-foreground',
    cardClass: 'bg-foreground/5 border-border',
    labelClass: 'text-muted-foreground',
  },
  {
    key: 'upcomingIn',
    labelKey: 'accounts.upcomingIn',
    prefix: '+',
    valueColor: 'text-theme-green',
    cardClass: 'bg-foreground/5 border-border',
    labelClass: 'text-muted-foreground',
  },
  {
    key: 'upcomingOut',
    labelKey: 'accounts.upcomingOut',
    prefix: '',
    valueColor: 'text-theme-red',
    cardClass: 'bg-foreground/5 border-border',
    labelClass: 'text-muted-foreground',
  },
  {
    key: 'projected',
    labelKey: 'accounts.projected',
    prefix: '',
    valueColor: 'text-theme-cyan',
    cardClass: 'bg-theme-cyan/10 border-theme-cyan/30',
    labelClass: 'text-theme-cyan',
  },
];

export function AccountForecastStrip({ balanceLabel, primary, breakdowns }: AccountForecastStripProps) {
  const { t, formatCents } = useI18n();

  const formatMetric = (amount: number, currency: SupportedCurrency, prefix: string) =>
    `${prefix}${formatCents(amount, currency)}`;

  return (
    <div className="grid grid-cols-1 @sm/main:grid-cols-2 @4xl/main:grid-cols-4 gap-4">
      {CARDS.map(card => {
        const label = card.labelKey ? t(card.labelKey) : balanceLabel;
        const isProjectedCard = card.key === 'projected';
        const isProjectedNegative =
          isProjectedCard &&
          (primary ? primary.totals.projected < 0 : Boolean(breakdowns?.some(item => item.totals.projected < 0)));
        const cardClass = isProjectedNegative ? 'bg-theme-red/10 border-theme-red/30' : card.cardClass;
        const labelClass = isProjectedNegative ? 'text-theme-red' : card.labelClass;
        const primaryValueColor = isProjectedNegative ? 'text-theme-red' : card.valueColor;

        return (
          <Card key={card.key} className={`p-4 min-w-0 ${cardClass}`}>
            <div className={`text-sm mb-1 ${labelClass}`}>{label}</div>
            {primary ? (
              <div className="min-w-0">
                <div
                  className={`text-2xl font-semibold tabular-nums truncate ${primaryValueColor}`}
                  title={formatMetric(primary.totals[card.key], primary.currency, card.prefix)}
                >
                  {formatMetric(primary.totals[card.key], primary.currency, card.prefix)}
                </div>
                {breakdowns &&
                  breakdowns.length > 0 &&
                  (() => {
                    const summary = breakdowns
                      .map(item => formatMetric(item.totals[card.key], item.currency, card.prefix))
                      .join(' · ');
                    return (
                      <div className="text-xs text-muted-foreground mt-1 tabular-nums truncate" title={summary}>
                        {summary}
                      </div>
                    );
                  })()}
              </div>
            ) : (
              <div className="space-y-0.5 min-w-0">
                {breakdowns?.map(item => {
                  const formatted = formatMetric(item.totals[card.key], item.currency, card.prefix);
                  const itemColor = isProjectedCard && item.totals.projected < 0 ? 'text-theme-red' : card.valueColor;
                  return (
                    <div
                      key={item.currency}
                      className={`text-xl font-semibold tabular-nums truncate ${itemColor}`}
                      title={formatted}
                    >
                      {formatted}
                    </div>
                  );
                })}
              </div>
            )}
          </Card>
        );
      })}
    </div>
  );
}
