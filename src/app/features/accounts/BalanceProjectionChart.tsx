import { ResponsiveContainer, AreaChart, Area, XAxis, YAxis, Tooltip, CartesianGrid, ReferenceLine } from 'recharts';
import { type DailyBalance } from '@/data/ledger';
import { formatShort } from '@/data/dates';
import { type SupportedCurrency } from '@/i18n/types';
import { useI18n } from '@/i18n';

export function BalanceProjectionChart({
  series,
  today,
  currency,
}: {
  series: DailyBalance[];
  today: Date;
  currency?: SupportedCurrency;
}) {
  const { t, formatCents, locale, currency: defaultCurrency } = useI18n();
  const activeCurrency = currency ?? defaultCurrency;
  if (series.length === 0) return null;

  const chartData = series.map(s => ({ ...s, dateStr: formatShort(s.date, locale) }));
  const todayStr = formatShort(today, locale);

  const { minVal, yAxisWidth } = (() => {
    let min = 0;
    let max = 0;
    for (const point of series) {
      for (const val of [point.actual, point.projected]) {
        if (val !== undefined) {
          if (val < min) min = val;
          if (val > max) max = val;
        }
      }
    }
    // Account for Recharts rounding the top/bottom ticks slightly beyond min/max
    const candidates = [min, max, Math.round(min * 1.25), Math.round(max * 1.25)];
    const maxLabelLen = candidates.reduce((longest, v) => Math.max(longest, formatCents(v, activeCurrency).length), 0);
    return { minVal: min, yAxisWidth: Math.max(60, maxLabelLen * 8 + 12) };
  })();

  return (
    <div className="h-[300px] w-full min-w-0">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={chartData} margin={{ top: 25, right: 10, left: 4, bottom: 0 }}>
          <defs>
            <linearGradient id="colorActual" x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor="var(--theme-cyan)" stopOpacity={0.3} />
              <stop offset="95%" stopColor="var(--theme-cyan)" stopOpacity={0} />
            </linearGradient>
            <linearGradient id="colorProjected" x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor="var(--theme-cyan)" stopOpacity={0.1} />
              <stop offset="95%" stopColor="var(--theme-cyan)" stopOpacity={0} />
            </linearGradient>
            <linearGradient id="colorNegative" x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor="var(--theme-red)" stopOpacity={0.3} />
              <stop offset="95%" stopColor="var(--theme-red)" stopOpacity={0.05} />
            </linearGradient>
          </defs>
          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" />
          <XAxis
            dataKey="dateStr"
            stroke="var(--border)"
            tick={{ fill: 'var(--muted-foreground)' }}
            fontSize={12}
            tickLine={false}
            axisLine={false}
          />
          <YAxis
            width={yAxisWidth}
            tickFormatter={v => formatCents(v, activeCurrency)}
            stroke="var(--border)"
            tick={{ fill: 'var(--muted-foreground)' }}
            fontSize={12}
            tickLine={false}
            axisLine={false}
          />
          <Tooltip
            formatter={(val: number) => formatCents(val, activeCurrency)}
            contentStyle={{
              backgroundColor: 'color-mix(in srgb, var(--background) 40%, transparent)',
              border: '1px solid var(--foreground)',
              borderRadius: '8px',
            }}
            labelStyle={{ color: 'var(--foreground)', fontWeight: 500, marginBottom: '4px' }}
          />
          <ReferenceLine
            x={todayStr}
            stroke="var(--muted-foreground)"
            strokeDasharray="3 3"
            label={{ position: 'top', value: t('common.today'), fill: 'var(--muted-foreground)', fontSize: 12 }}
          />
          {minVal < 0 && <ReferenceLine y={0} stroke="var(--border)" strokeDasharray="3 3" />}

          <Area
            type="monotone"
            dataKey="actual"
            stroke="var(--theme-cyan)"
            fillOpacity={1}
            fill="url(#colorActual)"
            isAnimationActive={false}
          />
          <Area
            type="stepAfter"
            dataKey="projected"
            stroke="var(--theme-cyan)"
            strokeDasharray="5 5"
            fillOpacity={1}
            fill="url(#colorProjected)"
            isAnimationActive={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
