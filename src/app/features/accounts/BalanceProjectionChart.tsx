import { useId } from 'react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  ReferenceLine,
  type TooltipProps,
} from 'recharts';
import { type DailyBalance } from '@/data/ledger';
import { formatShort } from '@/data/dates';
import { type SupportedCurrency } from '@/i18n/types';
import { useI18n } from '@/i18n';

function getSeriesBounds(series: DailyBalance[], key: 'actual' | 'projected') {
  let min = Infinity;
  let max = -Infinity;
  for (const point of series) {
    const val = point[key];
    if (val !== undefined) {
      if (val < min) min = val;
      if (val > max) max = val;
    }
  }
  if (min === Infinity) return { min: 0, max: 0 };
  return { min, max };
}

export function SeriesGradients({
  idPrefix,
  min,
  max,
  opacity,
}: {
  idPrefix: string;
  min: number;
  max: number;
  opacity: number;
}) {
  if (min >= 0) {
    return (
      <linearGradient id={`${idPrefix}-fill`} x1="0" y1="0" x2="0" y2="1">
        <stop offset="5%" stopColor="var(--theme-cyan)" stopOpacity={opacity} />
        <stop offset="95%" stopColor="var(--theme-cyan)" stopOpacity={0} />
      </linearGradient>
    );
  }

  if (max < 0) {
    return (
      <linearGradient id={`${idPrefix}-fill`} x1="0" y1="0" x2="0" y2="1">
        <stop offset="5%" stopColor="var(--theme-red)" stopOpacity={0} />
        <stop offset="95%" stopColor="var(--theme-red)" stopOpacity={opacity} />
      </linearGradient>
    );
  }

  const zeroOffset = `${((max / (max - min)) * 100).toFixed(2)}%`;

  return (
    <>
      <linearGradient id={`${idPrefix}-fill`} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="var(--theme-cyan)" stopOpacity={opacity} />
        <stop offset={zeroOffset} stopColor="var(--theme-cyan)" stopOpacity={0} />
        <stop offset={zeroOffset} stopColor="var(--theme-red)" stopOpacity={0} />
        <stop offset="100%" stopColor="var(--theme-red)" stopOpacity={opacity} />
      </linearGradient>
      <linearGradient id={`${idPrefix}-stroke`} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="var(--theme-cyan)" />
        <stop offset={zeroOffset} stopColor="var(--theme-cyan)" />
        <stop offset={zeroOffset} stopColor="var(--theme-red)" />
        <stop offset="100%" stopColor="var(--theme-red)" />
      </linearGradient>
    </>
  );
}

function getSeriesStroke(idPrefix: string, min: number, max: number) {
  if (min >= 0) return 'var(--theme-cyan)';
  if (max < 0) return 'var(--theme-red)';
  return `url(#${idPrefix}-stroke)`;
}

export function renderActiveDot({ cx, cy, value }: { cx?: number; cy?: number; value?: number | number[] }) {
  if (cx == null || cy == null) return <g />;
  const numericValue = Array.isArray(value) ? value[1] : value;
  const isNegative = numericValue !== undefined && numericValue < 0;
  return (
    <circle
      cx={cx}
      cy={cy}
      r={4}
      fill={isNegative ? 'var(--theme-red)' : 'var(--theme-cyan)'}
      stroke="var(--background)"
      strokeWidth={2}
    />
  );
}

export function BalanceTooltip({
  active,
  payload,
  label,
  currency,
  formatCents,
}: TooltipProps<number, string> & {
  currency: SupportedCurrency;
  formatCents: (cents: number, currency?: SupportedCurrency) => string;
}) {
  if (!active || !payload?.length) return null;
  const value = payload[0]?.value;
  if (value === undefined) return null;
  const isNegative = value < 0;
  return (
    <div className="bg-popover/95 backdrop-blur-xl border border-border/80 rounded-xl px-3 py-2 shadow-xl text-sm space-y-1">
      <p className="font-medium text-foreground">{label}</p>
      <p className={`font-semibold tabular-nums ${isNegative ? 'text-theme-red' : 'text-theme-cyan'}`}>
        {formatCents(value, currency)}
      </p>
    </div>
  );
}

export function BalanceProjectionChart({
  series,
  today,
  currency,
}: {
  series: DailyBalance[];
  today: Date;
  currency?: SupportedCurrency;
}) {
  const uid = useId().replace(/:/g, '');
  const { t, formatCents, locale, currency: defaultCurrency } = useI18n();
  const activeCurrency = currency ?? defaultCurrency;
  if (series.length === 0) return null;

  const chartData = series.map(s => ({ ...s, dateStr: formatShort(s.date, locale) }));
  const todayStr = formatShort(today, locale);
  const actualBounds = getSeriesBounds(series, 'actual');
  const projectedBounds = getSeriesBounds(series, 'projected');
  const actualId = `${uid}-actual`;
  const projectedId = `${uid}-projected`;

  const { minVal, yAxisWidth } = (() => {
    const min = Math.min(0, actualBounds.min, projectedBounds.min);
    const max = Math.max(0, actualBounds.max, projectedBounds.max);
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
            <SeriesGradients idPrefix={actualId} min={actualBounds.min} max={actualBounds.max} opacity={0.3} />
            <SeriesGradients
              idPrefix={projectedId}
              min={projectedBounds.min}
              max={projectedBounds.max}
              opacity={0.15}
            />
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
          <Tooltip content={<BalanceTooltip currency={activeCurrency} formatCents={formatCents} />} />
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
            stroke={getSeriesStroke(actualId, actualBounds.min, actualBounds.max)}
            fillOpacity={1}
            fill={`url(#${actualId}-fill)`}
            activeDot={renderActiveDot}
            isAnimationActive={false}
          />
          <Area
            type="stepAfter"
            dataKey="projected"
            stroke={getSeriesStroke(projectedId, projectedBounds.min, projectedBounds.max)}
            strokeDasharray="5 5"
            fillOpacity={1}
            fill={`url(#${projectedId}-fill)`}
            activeDot={renderActiveDot}
            isAnimationActive={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
