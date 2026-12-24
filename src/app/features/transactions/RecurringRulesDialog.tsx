import { useState } from 'react';
import { Repeat, Plus, Pencil, Ban, Trash2, Calendar, AlertCircle, ChevronDown, History } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/primitives/dialog';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/primitives/alert-dialog';
import { Button } from '@/components/primitives/button';
import { COLOR_CONFIG } from '@/data/settings';
import { getIcon } from '@/data/icons';
import { useFinance } from '@/state/FinanceContext';
import { useSettings } from '@/state/SettingsContext';
import { useNotify } from '@/state/NotificationsContext';
import { useI18n } from '@/i18n';
import { isRecurringRuleEnded, type RecurringRule } from '@/data/recurring';
import { formatRecurringCadence, formatRecurringPerUnit } from '@/components/shared/recurringLabels';

export type RecurringRulesDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onAddNew: () => void;
  onEditRule: (rule: RecurringRule) => void;
  childDialogOpen?: boolean;
};

type RuleDisplayState = 'active' | 'ended' | 'canceled';

function getRuleDisplayState(rule: RecurringRule, today: Date): RuleDisplayState {
  if (rule.status !== 'active') return 'canceled';
  return isRecurringRuleEnded(rule, today) ? 'ended' : 'active';
}

export function RecurringRulesDialog({
  open,
  onOpenChange,
  onAddNew,
  onEditRule,
  childDialogOpen = false,
}: RecurringRulesDialogProps) {
  const { recurringRules, cancelRecurringRule, deleteRecurringRule } = useFinance();
  const notify = useNotify();
  const { findAccount, findType } = useSettings();
  const { t, formatCents, formatDate } = useI18n();
  const [ruleToCancel, setRuleToCancel] = useState<RecurringRule | null>(null);
  const [ruleToDelete, setRuleToDelete] = useState<RecurringRule | null>(null);
  const [showInactive, setShowInactive] = useState(false);

  const today = new Date();
  const activeRules: RecurringRule[] = [];
  const inactiveRules: Array<{ rule: RecurringRule; displayState: Exclude<RuleDisplayState, 'active'> }> = [];

  for (const rule of recurringRules) {
    const displayState = getRuleDisplayState(rule, today);
    if (displayState === 'active') {
      activeRules.push(rule);
    } else {
      inactiveRules.push({ rule, displayState });
    }
  }

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      setShowInactive(false);
    }
    onOpenChange(nextOpen);
  };

  const renderRuleCard = (rule: RecurringRule, displayState: RuleDisplayState) => {
    const account = findAccount(rule.accountId);
    const typeConfig = findType(rule.typeId);
    const isIncome = rule.direction === 'income';
    const isActive = displayState === 'active';
    const isCanceled = displayState === 'canceled';
    const ruleCurrency = rule.currency;

    return (
      <div
        key={rule.id}
        className={`p-3 sm:p-3.5 rounded-xl border border-border bg-foreground/5 hover:border-theme-cyan/30 transition-all space-y-2${
          !isActive ? ' opacity-80' : ''
        }`}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1.5 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-semibold text-sm text-foreground truncate">{rule.description}</span>
              {!isActive && (
                <span className="text-[10px] font-medium px-2 py-0.5 rounded-full border bg-muted text-muted-foreground border-border">
                  {isCanceled ? t('transactions.statusCanceled') : t('transactions.statusEnded')}
                </span>
              )}
              <span
                className={`text-[10px] font-medium px-2 py-0.5 rounded-full border ${
                  rule.limit.kind === 'count' || rule.limit.kind === 'until'
                    ? 'bg-theme-orange/10 text-theme-orange border-theme-orange/25'
                    : 'bg-theme-cyan/10 text-theme-cyan border-theme-cyan/25'
                }`}
              >
                {rule.limit.kind === 'count'
                  ? t('transactions.ruleCountLimit', { count: String(rule.limit.count) })
                  : rule.limit.kind === 'until'
                    ? t('transactions.ruleUntilLimit', { date: formatDate(rule.limit.until) })
                    : t('transactions.ongoing')}
              </span>
              <span className="text-[10px] font-medium px-2 py-0.5 rounded-full border border-border/80 bg-foreground/5 text-muted-foreground">
                {formatRecurringCadence(t, rule.frequency, rule.interval)}
              </span>
            </div>

            <div className="flex items-center gap-x-2 gap-y-1 flex-wrap text-xs text-muted-foreground">
              {typeConfig &&
                (() => {
                  const colorMeta = COLOR_CONFIG[typeConfig.color] ?? COLOR_CONFIG.slate;
                  const TypeIcon = getIcon(typeConfig.icon);
                  return (
                    <span className="inline-flex items-center gap-1.5 min-w-0">
                      <TypeIcon className="w-3.5 h-3.5 shrink-0" style={{ color: colorMeta.textColor }} />
                      <span className="truncate text-foreground/80">{typeConfig.name}</span>
                    </span>
                  );
                })()}
              {account && (
                <span className="inline-flex items-center gap-1.5">
                  {typeConfig && <span>•</span>}
                  <span>{account.name}</span>
                </span>
              )}
            </div>
          </div>

          <div className="text-right shrink-0">
            <div
              className={`text-sm sm:text-base font-bold tracking-tight tabular-nums ${
                isIncome ? 'text-theme-green' : 'text-foreground'
              }`}
            >
              {isIncome ? '+' : '−'}
              {formatCents(rule.value, ruleCurrency)}
            </div>
            <div className="text-[11px] text-muted-foreground">
              {formatRecurringPerUnit(t, rule.frequency, rule.interval)}
            </div>
          </div>
        </div>

        <div className="pt-1.5 border-t border-border/40 flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
            <Calendar className="w-3 h-3 shrink-0" />
            <span>{t('transactions.startsOn', { date: formatDate(rule.startDate) })}</span>
          </div>
          <div className="flex items-center gap-0.5 shrink-0">
            {!isCanceled && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => onEditRule(rule)}
                className="h-6 px-1.5 text-[11px] text-muted-foreground hover:text-theme-cyan hover:bg-theme-cyan/10 gap-1"
              >
                <Pencil className="w-3 h-3" />
                <span>{t('common.edit')}</span>
              </Button>
            )}
            {isActive && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setRuleToCancel(rule)}
                className="h-6 px-1.5 text-[11px] text-muted-foreground hover:text-theme-orange hover:bg-theme-orange/10 gap-1"
              >
                <Ban className="w-3 h-3" />
                <span>{t('transactions.stopRecurrence')}</span>
              </Button>
            )}
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setRuleToDelete(rule)}
              className="h-6 px-1.5 text-[11px] text-muted-foreground hover:text-destructive hover:bg-destructive/10 gap-1"
            >
              <Trash2 className="w-3 h-3" />
              <span>{t('common.delete')}</span>
            </Button>
          </div>
        </div>
      </div>
    );
  };

  return (
    <>
      <Dialog open={open} onOpenChange={handleOpenChange}>
        <DialogContent
          className={`border-border bg-popover text-foreground sm:max-w-xl max-h-[calc(100dvh-2rem)] flex flex-col p-0 overflow-hidden${childDialogOpen ? ' invisible pointer-events-none' : ''}`}
        >
          <DialogHeader className="p-5 border-b border-border pr-12">
            <div className="flex items-center justify-between gap-3">
              <div className="space-y-0.5">
                <DialogTitle className="flex items-center gap-2 text-lg font-semibold">
                  <Repeat className="w-5 h-5 text-theme-cyan" />
                  <span>{t('transactions.recurringRulesTitle')}</span>
                </DialogTitle>
                <DialogDescription className="text-muted-foreground text-xs">
                  {t('transactions.recurringRulesSubtitle')}
                </DialogDescription>
              </div>
              <Button
                variant="cyan"
                size="sm"
                onClick={onAddNew}
                className="h-8 px-3 gap-1.5 text-xs font-semibold shrink-0 mr-1"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{t('transactions.newRecurringRule')}</span>
              </Button>
            </div>
          </DialogHeader>

          <div className="p-4 sm:p-5 overflow-y-auto space-y-3 flex-1">
            {recurringRules.length === 0 ? (
              <div className="py-12 text-center space-y-3">
                <div className="w-12 h-12 rounded-2xl bg-foreground/5 border border-border flex items-center justify-center mx-auto text-muted-foreground">
                  <AlertCircle className="w-6 h-6" />
                </div>
                <div className="space-y-1">
                  <h4 className="text-sm font-medium text-foreground">{t('transactions.noRecurringRules')}</h4>
                  <p className="text-xs text-muted-foreground max-w-xs mx-auto">
                    {t('transactions.noRecurringRulesDesc')}
                  </p>
                </div>
              </div>
            ) : (
              <>
                {activeRules.length === 0 ? (
                  <div className="py-6 px-4 text-center rounded-xl border border-dashed border-border bg-foreground/[0.02] space-y-1">
                    <h4 className="text-sm font-medium text-foreground">{t('transactions.noRecurringRules')}</h4>
                    <p className="text-xs text-muted-foreground max-w-xs mx-auto">
                      {t('transactions.noRecurringRulesDesc')}
                    </p>
                  </div>
                ) : (
                  activeRules.map(rule => renderRuleCard(rule, 'active'))
                )}

                {inactiveRules.length > 0 && (
                  <div className="border border-border/60 rounded-xl bg-foreground/[0.02] p-3.5 sm:p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="p-1.5 rounded-lg bg-muted text-muted-foreground shrink-0">
                          <History className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <div className="text-sm font-medium text-foreground truncate">
                            {t('transactions.inactiveSectionTitle', { count: inactiveRules.length })}
                          </div>
                          <div className="text-xs text-muted-foreground">{t('transactions.inactiveSectionDesc')}</div>
                        </div>
                      </div>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        aria-expanded={showInactive}
                        onClick={() => setShowInactive(prev => !prev)}
                        className="h-8 gap-1.5 border-border bg-foreground/5 text-foreground hover:bg-foreground/10 text-xs shrink-0"
                      >
                        {showInactive ? t('transactions.hideInactive') : t('transactions.showInactive')}
                        <ChevronDown
                          className={`w-3.5 h-3.5 transition-transform ${showInactive ? 'rotate-180' : ''}`}
                        />
                      </Button>
                    </div>

                    {showInactive && (
                      <div className="space-y-3 pt-1">
                        {inactiveRules.map(({ rule, displayState }) => renderRuleCard(rule, displayState))}
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
          </div>
        </DialogContent>
      </Dialog>

      <AlertDialog open={Boolean(ruleToCancel)} onOpenChange={isOpen => !isOpen && setRuleToCancel(null)}>
        <AlertDialogContent className="border-border bg-popover text-foreground sm:max-w-md">
          <AlertDialogHeader>
            <AlertDialogTitle>{t('transactions.stopRecurrenceTitle')}</AlertDialogTitle>
            <AlertDialogDescription className="text-muted-foreground">
              {ruleToCancel ? t('transactions.stopRecurrenceDesc', { description: ruleToCancel.description }) : ''}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="border-border bg-foreground/5 text-foreground hover:bg-foreground/10 hover:text-foreground">
              {t('common.cancel')}
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (ruleToCancel) {
                  const target = ruleToCancel;
                  const { undo } = cancelRecurringRule(target.id);
                  notify.undoable({
                    id: `undo-rule-cancel-${target.id}`,
                    messageKey: 'notifications.ops.ruleCanceled',
                    onUndo: undo,
                  });
                  setRuleToCancel(null);
                }
              }}
              className="bg-theme-orange/20 border border-theme-orange/40 text-theme-orange hover:bg-theme-orange/30"
            >
              {t('transactions.stopRecurrence')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={Boolean(ruleToDelete)} onOpenChange={isOpen => !isOpen && setRuleToDelete(null)}>
        <AlertDialogContent className="border-border bg-popover text-foreground sm:max-w-md">
          <AlertDialogHeader>
            <AlertDialogTitle>{t('transactions.deleteRuleConfirmTitle')}</AlertDialogTitle>
            <AlertDialogDescription className="text-muted-foreground">
              {ruleToDelete ? t('transactions.deleteRuleConfirmDesc', { description: ruleToDelete.description }) : ''}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="border-border bg-foreground/5 text-foreground hover:bg-foreground/10 hover:text-foreground">
              {t('common.cancel')}
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (ruleToDelete) {
                  const target = ruleToDelete;
                  const { undo } = deleteRecurringRule(target.id);
                  notify.undoable({
                    id: `undo-rule-delete-${target.id}`,
                    messageKey: 'notifications.ops.ruleDeleted',
                    onUndo: undo,
                  });
                  setRuleToDelete(null);
                }
              }}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {t('common.delete')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
