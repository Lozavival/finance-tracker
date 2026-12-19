import { useState } from 'react';
import { type Transaction, type TransactionDraft, type EditingTarget } from '@/data/transactions';
import { type RecurringRule, type RecurringScope } from '@/data/recurring';
import { useFinance, findTransferLegs, findInstallmentSeries, findRecurringSeries } from './FinanceContext';
import { useNotify } from './NotificationsContext';
import { useI18n } from '@/i18n';
import { logger } from '@/lib/logger';

const actionsLogger = logger.child('TransactionActions');

export function useTransactionActions() {
  const {
    transactions,
    recurringRules,
    loadedFromDate,
    ensureTransactionsLoaded,
    saveTransactionDraft,
    saveRecurringSeriesEdit,
    deleteTransactionTarget,
  } = useFinance();
  const notify = useNotify();
  const { t } = useI18n();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingTarget, setEditingTarget] = useState<EditingTarget | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Transaction | null>(null);
  const [initialRecurring, setInitialRecurring] = useState(false);

  function describeDraft(draft: TransactionDraft): string {
    if (draft.kind === 'transfer') {
      return t('common.transfer');
    }
    return draft.transaction.description || t('common.transaction');
  }

  function openAddDialog(options?: { recurring?: boolean }) {
    actionsLogger.debug('openAddDialog', options);
    setEditingTarget(null);
    setInitialRecurring(options?.recurring ?? false);
    setDialogOpen(true);
  }

  async function openEditDialog(transaction: Transaction) {
    setInitialRecurring(false);
    let sourceTransactions = transactions;
    const isGrouped = Boolean(transaction.transferId || transaction.installment || transaction.recurring);

    if (isGrouped && loadedFromDate) {
      const legs = findTransferLegs(sourceTransactions, transaction);
      const series = findInstallmentSeries(sourceTransactions, transaction);
      const recurringSeries = findRecurringSeries(sourceTransactions, transaction);
      const incompleteTransfer = Boolean(transaction.transferId && !legs);
      const incompleteInstallment = Boolean(
        transaction.installment && (!series || series.length < transaction.installment.total),
      );
      const matchingRule = transaction.recurring
        ? recurringRules.find(r => r.id === transaction.recurring!.ruleId)
        : undefined;
      const incompleteRecurring = Boolean(
        transaction.recurring &&
        (!recurringSeries ||
          (transaction.recurring.total && recurringSeries.length < transaction.recurring.total) ||
          (matchingRule && matchingRule.startDate.getTime() < loadedFromDate.getTime())),
      );
      if (incompleteTransfer || incompleteInstallment || incompleteRecurring) {
        sourceTransactions = await ensureTransactionsLoaded(null);
      }
    }

    const legs = findTransferLegs(sourceTransactions, transaction);
    const series = findInstallmentSeries(sourceTransactions, transaction);
    const recurringSeries = findRecurringSeries(sourceTransactions, transaction);
    let target: EditingTarget;
    if (legs) {
      target = { kind: 'transfer', outgoing: legs.outgoing, incoming: legs.incoming };
    } else if (series) {
      target = { kind: 'installments', series };
    } else if (recurringSeries && transaction.recurring) {
      target = {
        kind: 'recurring',
        series: recurringSeries,
        ruleId: transaction.recurring.ruleId,
        anchorTransaction: transaction,
      };
    } else {
      target = { kind: 'single', transaction };
    }
    actionsLogger.info('openEditDialog', { id: transaction.id, targetKind: target.kind });
    setEditingTarget(target);
    setDialogOpen(true);
  }

  async function openEditRecurringRule(rule: RecurringRule) {
    setInitialRecurring(false);
    let sourceTransactions = transactions;
    if (loadedFromDate) {
      sourceTransactions = await ensureTransactionsLoaded(null);
    }

    const series = sourceTransactions
      .filter(tx => tx.recurring?.ruleId === rule.id)
      .sort(
        (a, b) => a.date.getTime() - b.date.getTime() || (a.recurring?.iteration ?? 0) - (b.recurring?.iteration ?? 0),
      );

    const ruleAsAnchor: Transaction = {
      id: `__rule_${rule.id}__`,
      description: rule.description,
      value: rule.value,
      currency: rule.currency,
      date: rule.startDate,
      direction: rule.direction,
      typeId: rule.typeId,
      accountId: rule.accountId,
      ...(rule.paymentMethodId ? { paymentMethodId: rule.paymentMethodId } : {}),
      recurring: {
        ruleId: rule.id,
        iteration: 1,
        ...(rule.limit.kind === 'count' ? { total: rule.limit.count } : {}),
        ...(rule.limit.kind === 'until' ? { until: rule.limit.until } : {}),
        frequency: rule.frequency,
        interval: rule.interval,
      },
    };

    actionsLogger.info('openEditRecurringRule', { ruleId: rule.id, seriesCount: series.length });
    setEditingTarget({
      kind: 'recurring',
      series,
      ruleId: rule.id,
      anchorTransaction: ruleAsAnchor,
      isRuleEdit: true,
    });
    setDialogOpen(true);
  }

  function saveTransaction(draft: TransactionDraft, scope?: RecurringScope) {
    const isEdit = editingTarget !== null;
    actionsLogger.info('saveTransaction draft submitted', { kind: draft.kind, isEdit, scope });
    const desc = describeDraft(draft);

    if (
      editingTarget?.kind === 'recurring' &&
      draft.kind === 'recurring' &&
      (scope === 'this-and-future' || scope === 'all')
    ) {
      const { undo, updatedCount } = saveRecurringSeriesEdit(draft, editingTarget, scope);
      notify.undoable({
        id: `undo-tx-edit-${editingTarget.ruleId}`,
        messageKey: updatedCount > 1 ? 'notifications.ops.txSeriesUpdated' : 'notifications.ops.txUpdated',
        params: { count: updatedCount, description: desc },
        onUndo: undo,
      });
    } else {
      const savePromise = saveTransactionDraft(draft, editingTarget, scope);
      if (isEdit) {
        notify.successWhen(savePromise, 'notifications.ops.txUpdated', {
          id: 'tx-saved',
          params: { description: desc },
        });
      } else if (draft.kind === 'transfer') {
        notify.successWhen(savePromise, 'notifications.ops.transferAdded', {
          id: 'tx-saved',
          params: { description: desc },
        });
      } else if (draft.kind === 'installments') {
        notify.successWhen(savePromise, 'notifications.ops.installmentsAdded', {
          id: 'tx-saved',
          params: { count: draft.count, description: desc },
        });
      } else if (draft.kind === 'recurring') {
        notify.successWhen(savePromise, 'notifications.ops.recurringAdded', {
          id: 'tx-saved',
          params: { description: desc },
        });
      } else {
        notify.successWhen(savePromise, 'notifications.ops.txAdded', {
          id: 'tx-saved',
          params: { description: desc },
        });
      }
    }

    setDialogOpen(false);
    setEditingTarget(null);
    setInitialRecurring(false);
  }

  function deleteTransaction(scope: 'only-this' | 'this-and-future' | 'all' = 'only-this') {
    if (deleteTarget) {
      const target = deleteTarget;
      actionsLogger.info('deleteTransaction confirmed', { id: target.id, scope });
      const { undo, removedCount } = deleteTransactionTarget(target, scope);
      notify.undoable({
        id: `undo-tx-${target.id}`,
        messageKey: removedCount > 1 ? 'notifications.ops.txSeriesDeleted' : 'notifications.ops.txDeleted',
        params: { count: removedCount },
        onUndo: undo,
      });
      setDeleteTarget(null);
    }
  }

  return {
    dialogOpen,
    setDialogOpen,
    editingTarget,
    setEditingTarget,
    deleteTarget,
    setDeleteTarget,
    initialRecurring,
    openAddDialog,
    openEditDialog,
    openEditRecurringRule,
    saveTransaction,
    deleteTransaction,
  };
}
