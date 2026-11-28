import { CreditCard } from 'lucide-react';
import { type CardStatement, getCardUsage } from '@/data/cardStatements';
import { Card } from '@/components/primitives/card';
import { ProgressBar } from '@/components/shared/ProgressBar';
import { useSettings } from '@/state/SettingsContext';
import { useI18n } from '@/i18n';

type CardLimitUsageCardProps = {
  accountId: string;
  statements: CardStatement[];
};

export function CardLimitUsageCard({ accountId, statements }: CardLimitUsageCardProps) {
  const { settings, findAccount } = useSettings();
  const { t, formatCents } = useI18n();
  const account = findAccount(accountId);

  if (!account?.card) return null;

  const usage = getCardUsage(statements, accountId, settings);
  const limitCurrency = account.currencies[0] ?? 'USD';
  const usagePct = usage.limit > 0 ? (usage.used / usage.limit) * 100 : 0;

  return (
    <Card className="@container min-w-0 p-4 sm:p-5 bg-foreground/5 border-border">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <CreditCard className="w-4 h-4 text-theme-cyan shrink-0" />
          <span className="text-foreground truncate">{t('accounts.currentLimitUsage')}</span>
        </div>
        <span className="text-foreground font-medium tabular-nums">
          {formatCents(usage.used, limitCurrency)} / {formatCents(usage.limit, limitCurrency)}
        </span>
      </div>
      <ProgressBar value={usagePct} />
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground mt-2 tabular-nums">
        <span>
          {t('accounts.available')}: {formatCents(usage.available, limitCurrency)}
        </span>
        <span>{Math.round(usagePct)}%</span>
      </div>
    </Card>
  );
}
