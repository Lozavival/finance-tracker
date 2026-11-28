import { useState } from 'react';
import {
  Wallet,
  TrendingUp,
  TrendingDown,
  Target,
  Sparkles,
  ArrowUpRight,
  ArrowDownRight,
  ChevronRight,
} from 'lucide-react';
import { Card } from '@/components/primitives/card';
import { Popover, PopoverTrigger, PopoverContent } from '@/components/primitives/popover';
import { ProgressBar } from '@/components/shared/ProgressBar';
import { useI18n } from '@/i18n';
import { type DashboardKpis } from '@/data/analytics';
import { type FinancialAlert } from '@/data/notifications';
import { useNotifications } from '@/state/NotificationsContext';
import { SmartInsightsContent } from './SmartInsightsContent';

interface DashboardKpisProps {
  kpis: DashboardKpis;
  alerts: FinancialAlert[];
}

export function DashboardKpisSection({ kpis, alerts }: DashboardKpisProps) {
  const { t, formatCents, currency } = useI18n();
  const { dismissAlert } = useNotifications();
  const [popoverOpen, setPopoverOpen] = useState(false);

  const activeCount = alerts.length;

  const isBalanceUp = kpis.balanceChangePercentage >= 0;
  const isCashFlowPositive = kpis.netSavingsCents !== null ? kpis.netSavingsCents >= 0 : kpis.netSavings >= 0;
  const isBudgetPacingGood = kpis.budgetPercentUsed <= kpis.monthProgressPercent;

  const brlNetCents = kpis.inflowByCurrency.BRL - kpis.outflowByCurrency.BRL;
  const usdNetCents = kpis.inflowByCurrency.USD - kpis.outflowByCurrency.USD;
  const hasBrlCashFlow = kpis.inflowByCurrency.BRL > 0 || kpis.outflowByCurrency.BRL > 0;
  const hasUsdCashFlow = kpis.inflowByCurrency.USD > 0 || kpis.outflowByCurrency.USD > 0;
  const hasMultiCurrencyCashFlow = hasBrlCashFlow && hasUsdCashFlow;
  const hasForeignCashFlowWithoutRate = !kpis.hasRate && (currency === 'BRL' ? hasUsdCashFlow : hasBrlCashFlow);

  function handleDismiss(key: string) {
    dismissAlert(key);
  }

  return (
    <div className="grid grid-cols-1 @2xl/main:grid-cols-2 @5xl/main:grid-cols-4 gap-4 sm:gap-6">
      {/* 1. Total Net Balance */}
      <Card
        className="p-6 bg-foreground/5 backdrop-blur-xl border border-theme-cyan/30 
                   hover:shadow-[0_0_25px_var(--shadow-glow-cyan)] transition-all duration-300 relative overflow-hidden group"
      >
        <div className="flex items-center justify-between mb-4">
          <div className="w-11 h-11 rounded-xl bg-theme-cyan/15 border border-theme-cyan/30 flex items-center justify-center text-theme-cyan">
            <Wallet className="size-5" />
          </div>
          <div
            className={`inline-flex items-center gap-1 text-xs font-semibold px-2 py-0.5 rounded-md border ${
              isBalanceUp
                ? 'bg-theme-green/10 text-theme-green border-theme-green/30'
                : 'bg-theme-red/10 text-theme-red border-theme-red/30'
            }`}
          >
            {isBalanceUp ? <ArrowUpRight className="size-3.5" /> : <ArrowDownRight className="size-3.5" />}
            <span>
              {isBalanceUp ? '+' : ''}
              {kpis.balanceChangePercentage.toFixed(1)}%
            </span>
          </div>
        </div>

        <div className="relative z-10 min-w-0">
          <p className="text-muted-foreground text-xs uppercase tracking-wider font-medium mb-1">
            {t('dashboard.netLiquidBalance')}
          </p>
          {kpis.hasRate && kpis.totalBalanceCents !== null ? (
            <div className="min-w-0">
              <p
                className="text-foreground text-2xl font-bold tracking-tight mb-1 tabular-nums truncate"
                title={formatCents(kpis.totalBalanceCents, currency)}
              >
                {formatCents(kpis.totalBalanceCents, currency)}
              </p>
              <div className="flex items-center justify-between text-xs text-muted-foreground min-w-0">
                <span className="truncate tabular-nums">
                  {formatCents(kpis.balancesByCurrency.BRL, 'BRL')} · {formatCents(kpis.balancesByCurrency.USD, 'USD')}
                </span>
                <span className="shrink-0 ml-2 text-muted-foreground/80">{t('dashboard.vsLastMonth')}</span>
              </div>
            </div>
          ) : (
            <div className="min-w-0">
              {kpis.hasMultipleCurrencies ? (
                <div className="min-w-0">
                  <div className="space-y-0.5 mb-1.5 min-w-0">
                    <p
                      className="text-foreground text-xl font-bold tracking-tight tabular-nums truncate"
                      title={formatCents(kpis.balancesByCurrency.BRL, 'BRL')}
                    >
                      {formatCents(kpis.balancesByCurrency.BRL, 'BRL')}
                    </p>
                    <p
                      className="text-foreground text-xl font-bold tracking-tight tabular-nums truncate"
                      title={formatCents(kpis.balancesByCurrency.USD, 'USD')}
                    >
                      {formatCents(kpis.balancesByCurrency.USD, 'USD')}
                    </p>
                  </div>
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-theme-cyan font-medium">{t('accounts.breakdown')}</span>
                    <span className="text-muted-foreground">{t('dashboard.vsLastMonth')}</span>
                  </div>
                </div>
              ) : (
                <div className="min-w-0">
                  <p
                    className="text-foreground text-2xl font-bold tracking-tight mb-1 tabular-nums truncate"
                    title={formatCents(kpis.totalBalance)}
                  >
                    {formatCents(kpis.totalBalance)}
                  </p>
                  <p className="text-xs text-muted-foreground">{t('dashboard.vsLastMonth')}</p>
                </div>
              )}
            </div>
          )}
        </div>
      </Card>

      {/* 2. Monthly Cash Flow */}
      <Card
        className="p-6 bg-foreground/5 backdrop-blur-xl border border-theme-green/30 
                   hover:shadow-[0_0_25px_var(--shadow-glow-green)] transition-all duration-300 relative overflow-hidden group"
      >
        <div className="flex items-center justify-between mb-4">
          <div className="w-11 h-11 rounded-xl bg-theme-green/15 border border-theme-green/30 flex items-center justify-center text-theme-green">
            {isCashFlowPositive ? <TrendingUp className="size-5" /> : <TrendingDown className="size-5" />}
          </div>
          <div className="inline-flex items-center gap-1 text-xs font-semibold px-2 py-0.5 rounded-md bg-foreground/5 text-muted-foreground border border-border/60">
            <span>
              {kpis.netSavingsCents !== null ? `${kpis.savingsRate.toFixed(1)}%` : '—'} {t('dashboard.savingsRate')}
            </span>
          </div>
        </div>

        <div className="relative z-10 min-w-0">
          <p className="text-muted-foreground text-xs uppercase tracking-wider font-medium mb-1">
            {t('dashboard.monthlyCashFlow')}
          </p>
          {kpis.hasRate && kpis.netSavingsCents !== null ? (
            <div className="min-w-0">
              <p
                className={`text-2xl font-bold tracking-tight mb-1 tabular-nums truncate ${
                  isCashFlowPositive ? 'text-theme-green' : 'text-theme-red'
                }`}
                title={`${isCashFlowPositive ? '+' : ''}${formatCents(kpis.netSavingsCents, currency)}`}
              >
                {isCashFlowPositive ? '+' : ''}
                {formatCents(kpis.netSavingsCents, currency)}
              </p>
              <div className="flex items-center justify-between text-xs text-muted-foreground min-w-0">
                <span className="truncate tabular-nums">
                  {hasMultiCurrencyCashFlow ? (
                    <>
                      {brlNetCents >= 0 ? '+' : ''}
                      {formatCents(brlNetCents, 'BRL')} · {usdNetCents >= 0 ? '+' : ''}
                      {formatCents(usdNetCents, 'USD')}
                    </>
                  ) : (
                    t('dashboard.netSavings')
                  )}
                </span>
                <span className="shrink-0 ml-2 text-muted-foreground/80">{t('dashboard.thisMonth')}</span>
              </div>
            </div>
          ) : (
            <div className="min-w-0">
              {hasMultiCurrencyCashFlow || hasForeignCashFlowWithoutRate ? (
                <div className="min-w-0">
                  <div className="space-y-0.5 mb-1.5 min-w-0">
                    <p
                      className={`text-xl font-bold tracking-tight tabular-nums truncate ${
                        brlNetCents >= 0 ? 'text-theme-green' : 'text-theme-red'
                      }`}
                      title={`${brlNetCents >= 0 ? '+' : ''}${formatCents(brlNetCents, 'BRL')}`}
                    >
                      {brlNetCents >= 0 ? '+' : ''}
                      {formatCents(brlNetCents, 'BRL')}
                    </p>
                    <p
                      className={`text-xl font-bold tracking-tight tabular-nums truncate ${
                        usdNetCents >= 0 ? 'text-theme-green' : 'text-theme-red'
                      }`}
                      title={`${usdNetCents >= 0 ? '+' : ''}${formatCents(usdNetCents, 'USD')}`}
                    >
                      {usdNetCents >= 0 ? '+' : ''}
                      {formatCents(usdNetCents, 'USD')}
                    </p>
                  </div>
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-theme-green font-medium">{t('accounts.breakdown')}</span>
                    <span className="text-muted-foreground">{t('dashboard.thisMonth')}</span>
                  </div>
                </div>
              ) : (
                <div className="min-w-0">
                  <p
                    className={`text-2xl font-bold tracking-tight mb-1 tabular-nums truncate ${
                      isCashFlowPositive ? 'text-theme-green' : 'text-theme-red'
                    }`}
                    title={`${isCashFlowPositive ? '+' : ''}${formatCents(kpis.netSavings)}`}
                  >
                    {isCashFlowPositive ? '+' : ''}
                    {formatCents(kpis.netSavings)}
                  </p>
                  <p className="text-xs text-muted-foreground">{t('dashboard.thisMonth')}</p>
                </div>
              )}
            </div>
          )}
        </div>
      </Card>

      {/* 3. Budget Status & Pacing */}
      <Card
        className="p-6 bg-foreground/5 backdrop-blur-xl border border-theme-blue/30 
                   hover:shadow-[0_0_25px_var(--shadow-glow-blue)] transition-all duration-300 relative overflow-hidden group"
      >
        <div className="flex items-center justify-between mb-4">
          <div className="w-11 h-11 rounded-xl bg-theme-blue/15 border border-theme-blue/30 flex items-center justify-center text-theme-blue">
            <Target className="size-5" />
          </div>
          <div
            className={`inline-flex items-center gap-1 text-xs font-semibold px-2 py-0.5 rounded-md border ${
              isBudgetPacingGood
                ? 'bg-theme-green/10 text-theme-green border-theme-green/30'
                : 'bg-theme-orange/10 text-theme-orange border-theme-orange/30'
            }`}
          >
            <span>{isBudgetPacingGood ? t('dashboard.onTrack') : t('dashboard.aheadOfPace')}</span>
          </div>
        </div>

        <div className="relative z-10 min-w-0">
          <div className="flex items-center justify-between mb-1">
            <p className="text-muted-foreground text-xs uppercase tracking-wider font-medium">
              {t('dashboard.budgetStatus')}
            </p>
            <span className="text-xs font-bold text-foreground tabular-nums">{kpis.budgetPercentUsed.toFixed(0)}%</span>
          </div>
          <div className="flex flex-wrap items-baseline gap-x-1.5 mb-2 min-w-0">
            <span
              className="text-foreground text-2xl font-bold tracking-tight tabular-nums truncate max-w-full"
              title={formatCents(kpis.budgetSpent)}
            >
              {formatCents(kpis.budgetSpent)}
            </span>
            <span
              className="text-xs font-normal text-muted-foreground tabular-nums truncate max-w-full"
              title={formatCents(kpis.budgetBase)}
            >
              / {formatCents(kpis.budgetBase)}
            </span>
          </div>
          <ProgressBar
            value={Math.min(kpis.budgetPercentUsed, 100)}
            color={isBudgetPacingGood ? 'var(--theme-blue)' : 'var(--theme-orange)'}
            className="h-1.5 mb-2"
          />
          <p className="text-[11px] text-muted-foreground">
            {t('dashboard.budgetPacing', {
              day: String(kpis.dayOfMonth),
              total: String(kpis.daysInMonth),
              percent: String(Math.round(kpis.monthProgressPercent)),
            })}
          </p>
        </div>
      </Card>

      {/* 4. Smart Insights Signal Count & Interactive Popover */}
      <Popover open={popoverOpen} onOpenChange={setPopoverOpen}>
        <PopoverTrigger asChild>
          <Card
            role="button"
            tabIndex={0}
            aria-label={t('dashboard.financialSignals')}
            onKeyDown={e => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                setPopoverOpen(prev => !prev);
              }
            }}
            className="p-6 bg-foreground/5 backdrop-blur-xl border border-theme-orange/30 
                       hover:shadow-[0_0_25px_var(--shadow-glow-orange)] hover:border-theme-orange/50 
                       transition-all duration-300 relative overflow-hidden group cursor-pointer text-left select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <div className="flex items-center justify-between mb-4">
              <div className="w-11 h-11 rounded-xl bg-theme-orange/15 border border-theme-orange/30 flex items-center justify-center text-theme-orange">
                <Sparkles className="size-5" />
              </div>
              <div
                className={`inline-flex items-center gap-1 text-xs font-semibold px-2 py-0.5 rounded-md border ${
                  activeCount > 0
                    ? 'bg-theme-orange/10 text-theme-orange border-theme-orange/30'
                    : 'bg-theme-green/10 text-theme-green border-theme-green/30'
                }`}
              >
                <span>{activeCount > 0 ? `${activeCount} ${t('common.warning')}(s)` : t('common.success')}</span>
              </div>
            </div>

            <div className="relative z-10">
              <p className="text-muted-foreground text-xs uppercase tracking-wider font-medium mb-1">
                {t('dashboard.financialSignals')}
              </p>
              <p className="text-foreground text-2xl font-bold tracking-tight mb-1">
                {activeCount > 0
                  ? t('dashboard.activeAlertsCount', { count: String(activeCount) })
                  : t('dashboard.allSystemsNormal')}
              </p>
              <div className="flex items-center justify-between text-xs text-muted-foreground mt-2">
                <span>{activeCount > 0 ? t('dashboard.clickToViewSignals') : t('dashboard.allSystemsNormal')}</span>
                <ChevronRight className="size-3.5 text-theme-orange group-hover:translate-x-0.5 transition-transform shrink-0" />
              </div>
            </div>
          </Card>
        </PopoverTrigger>

        <PopoverContent
          align="end"
          sideOffset={8}
          className="w-[calc(100vw-2rem)] sm:w-[min(440px,calc(100vw-2rem))] max-h-[min(500px,75dvh)] overflow-y-auto p-4 bg-popover/95 backdrop-blur-xl border border-border/80 rounded-2xl shadow-2xl space-y-3 z-50"
        >
          <SmartInsightsContent alerts={alerts} onDismiss={handleDismiss} onClose={() => setPopoverOpen(false)} />
        </PopoverContent>
      </Popover>
    </div>
  );
}
