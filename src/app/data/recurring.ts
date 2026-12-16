import { addMonthsClamped, toLocalDateString } from './dates';
import type { Transaction, TransactionDirection, TransactionDraft } from './transactions';

import { type SupportedCurrency } from '@/i18n/types';
import { logger } from '../lib/logger';

const recurringLogger = logger.child('Recurring');

export const RECURRING_PROJECTION_MONTHS = 24;
export const MAX_RECURRING_COUNT = 600;

export const RECURRING_SCOPES = ['only-this', 'this-and-future', 'all'] as const;
export type RecurringScope = (typeof RECURRING_SCOPES)[number];

export type RecurrenceFrequency = 'monthly';

export type RecurrenceLimit = { kind: 'infinite' } | { kind: 'count'; count: number };

export type RecurringRule = {
  id: string;
  description: string;
  value: number; // monthly amount in integer cents
  currency: SupportedCurrency;
  direction: TransactionDirection;
  typeId: string;
  accountId: string;
  paymentMethodId?: string;
  startDate: Date;
  frequency: RecurrenceFrequency;
  limit: RecurrenceLimit;
  status: 'active' | 'canceled';
  createdAt: Date;
  canceledAt?: Date;
};

export type RecurringInfo = {
  ruleId: string;
  iteration: number; // 1-based index (1, 2, 3...)
  total?: number; // total count if fixed; undefined if infinite
  frequency: RecurrenceFrequency;
};

/**
 * Generates transaction instances for a recurring rule.
 * For fixed count: generates exactly `rule.limit.count` occurrences.
 * For infinite: generates `horizonMonths` occurrences (default 24) starting from `startDate`.
 */
export function buildRecurringTransactions(
  rule: RecurringRule,
  generateId: (index: number) => string,
  horizonMonths = RECURRING_PROJECTION_MONTHS,
): Transaction[] {
  const rawCount = rule.limit.kind === 'count' ? rule.limit.count : horizonMonths;
  const count = Number.isFinite(rawCount) ? Math.min(MAX_RECURRING_COUNT, Math.max(1, Math.trunc(rawCount))) : 1;
  const transactions: Transaction[] = [];

  for (let i = 0; i < count; i++) {
    const txDate = addMonthsClamped(rule.startDate, i);

    // If the rule was canceled on a specific date, skip occurrences on or after that date
    if (rule.canceledAt && txDate.getTime() >= rule.canceledAt.getTime()) {
      break;
    }

    transactions.push({
      id: generateId(i),
      date: txDate,
      description: rule.description,
      typeId: rule.typeId,
      direction: rule.direction,
      value: rule.value,
      currency: rule.currency,
      accountId: rule.accountId,
      paymentMethodId: rule.paymentMethodId,
      recurring: {
        ruleId: rule.id,
        iteration: i + 1,
        total: rule.limit.kind === 'count' ? count : undefined,
        frequency: rule.frequency,
      },
    });
  }

  recurringLogger.debug('buildRecurringTransactions generated instances', {
    ruleId: rule.id,
    count: transactions.length,
    limitKind: rule.limit.kind,
    canceledAt: rule.canceledAt,
  });

  return transactions;
}

export function findRecurringSeries(transactions: Transaction[], tx: Transaction): Transaction[] | null {
  if (!tx.recurring) return null;
  const series = transactions.filter(t => t.recurring?.ruleId === tx.recurring!.ruleId);
  if (series.length === 0) return null;
  return series.sort((a, b) => a.date.getTime() - b.date.getTime());
}

export function formatRecurringLabel(info: RecurringInfo, defaultLabel = 'Monthly'): string {
  if (info.total && info.total > 0) {
    return `${info.iteration}/${info.total} • ${defaultLabel}`;
  }
  return defaultLabel;
}

/**
 * Resolves the rule `startDate` when applying an `'all'` scope edit from an anchor occurrence.
 * Preserves `originalStartDate` if the anchor date was not changed, shifts it by the edited month
 * delta and sets the new day-of-month (clamped to month-end) if changed mid-series, or uses
 * `editedDate` directly when editing the first occurrence.
 */
export function resolveAllScopeStartDate(originalStartDate: Date, anchorDate: Date, editedDate: Date): Date {
  if (toLocalDateString(anchorDate) === toLocalDateString(originalStartDate)) {
    return editedDate;
  }
  if (toLocalDateString(editedDate) === toLocalDateString(anchorDate)) {
    return originalStartDate;
  }
  const monthDelta =
    (editedDate.getFullYear() - anchorDate.getFullYear()) * 12 + (editedDate.getMonth() - anchorDate.getMonth());
  const shifted = addMonthsClamped(originalStartDate, monthDelta);
  const lastDay = new Date(shifted.getFullYear(), shifted.getMonth() + 1, 0).getDate();
  return new Date(shifted.getFullYear(), shifted.getMonth(), Math.min(editedDate.getDate(), lastDay), 0, 0, 0, 0);
}

/**
 * Computes how many leading occurrence slots precede an anchor occurrence, accounting
 * for both remaining prior occurrences on the rule and any detached/deleted earlier slots.
 */
export function resolvePriorOccurrenceOffset(priorRemainingCount: number, anchorIteration?: number): number {
  const iterationOffset = anchorIteration && anchorIteration > 0 ? anchorIteration - 1 : 0;
  return Math.max(0, priorRemainingCount, iterationOffset);
}

/**
 * Adjusts a fixed-count recurrence limit when splitting a series with `'this-and-future'`.
 * If the user left the original count unchanged, subtracts `priorCount` occurrences so the
 * remaining series completes the original total; otherwise honors the user's explicit limit.
 */
export function resolveThisAndFutureLimit(
  draftLimit: RecurrenceLimit,
  originalRule: RecurringRule | undefined,
  priorCount: number,
): RecurrenceLimit {
  if (
    draftLimit.kind === 'count' &&
    originalRule?.limit.kind === 'count' &&
    draftLimit.count === originalRule.limit.count &&
    priorCount > 0
  ) {
    return { kind: 'count', count: Math.max(1, draftLimit.count - priorCount) };
  }
  return draftLimit;
}

export type RecurringEditPlan = {
  /** Rules to update in-place (existing IDs) or insert (new IDs) */
  upsertRules: RecurringRule[];
  /** Existing transaction IDs to remove before inserting `upsertTransactions` */
  deleteTransactionIds: string[];
  /** Transactions to insert (preserving existing IDs for patched occurrences) */
  upsertTransactions: Transaction[];
};

export type PlanRecurringEditParams = {
  draft: Extract<TransactionDraft, { kind: 'recurring' }>;
  ruleId: string;
  scope: RecurringScope;
  anchorTx: Transaction;
  originalRule: RecurringRule | undefined;
  ruleTransactions: Transaction[];
  today: Date;
  generateId: () => string;
  generateRuleId?: () => string;
};

/**
 * Plans an in-place, field-level edit for a recurring series under Policy 2:
 * - `'only-this'` updates only `anchorTx` while keeping its `recurring` link intact.
 * - `'this-and-future'` and `'all'` diff `draft` against `anchorTx` and patch only changed
 *   fields on uncustomized occurrences (preserving per-occurrence overrides on other fields
 *   and on previously customized values of the same field).
 */
export function planRecurringEdit({
  draft,
  ruleId,
  scope,
  anchorTx,
  originalRule,
  ruleTransactions,
  today,
  generateId,
  generateRuleId = generateId,
}: PlanRecurringEditParams): RecurringEditPlan {
  const sortedRuleTxs = [...ruleTransactions].sort(
    (a, b) => a.date.getTime() - b.date.getTime() || (a.recurring?.iteration ?? 0) - (b.recurring?.iteration ?? 0),
  );

  if (scope === 'only-this') {
    return {
      upsertRules: [],
      deleteTransactionIds: [anchorTx.id],
      upsertTransactions: [
        {
          ...draft.transaction,
          id: anchorTx.id,
          date: draft.startDate,
          value: draft.value,
          ...(anchorTx.recurring ? { recurring: anchorTx.recurring } : {}),
        },
      ],
    };
  }

  const fallbackRef = sortedRuleTxs[0] ?? anchorTx;
  const baseRule: RecurringRule = originalRule ?? {
    id: ruleId,
    description: fallbackRef.description,
    value: fallbackRef.value,
    currency: fallbackRef.currency,
    direction: fallbackRef.direction,
    typeId: fallbackRef.typeId,
    accountId: fallbackRef.accountId,
    paymentMethodId: fallbackRef.paymentMethodId,
    startDate: fallbackRef.date,
    frequency: 'monthly',
    limit: draft.limit,
    status: 'active',
    createdAt: today,
  };

  const changed = {
    description: draft.transaction.description !== anchorTx.description,
    value: draft.value !== anchorTx.value,
    direction: draft.transaction.direction !== anchorTx.direction,
    typeId: draft.transaction.typeId !== anchorTx.typeId,
    accountId: draft.transaction.accountId !== anchorTx.accountId,
    currency: draft.transaction.currency !== anchorTx.currency,
    paymentMethodId: (draft.transaction.paymentMethodId ?? undefined) !== (anchorTx.paymentMethodId ?? undefined),
    date: toLocalDateString(draft.startDate) !== toLocalDateString(anchorTx.date),
    limit:
      draft.limit.kind !== baseRule.limit.kind ||
      (draft.limit.kind === 'count' && baseRule.limit.kind === 'count' && draft.limit.count !== baseRule.limit.count),
  };

  const nextDirection = changed.direction ? draft.transaction.direction : baseRule.direction;
  const mergedTemplate = {
    description: changed.description ? draft.transaction.description : baseRule.description,
    value: changed.value ? draft.value : baseRule.value,
    direction: nextDirection,
    typeId: changed.direction || changed.typeId ? draft.transaction.typeId : baseRule.typeId,
    accountId: changed.accountId ? draft.transaction.accountId : baseRule.accountId,
    currency: changed.accountId || changed.currency ? draft.transaction.currency : baseRule.currency,
    paymentMethodId:
      nextDirection === 'income'
        ? undefined
        : changed.direction || changed.accountId || changed.paymentMethodId
          ? draft.transaction.paymentMethodId
          : baseRule.paymentMethodId,
  };

  function patchOccurrence(
    tx: Transaction,
    targetRule: RecurringRule,
    origIter: number,
    newIter: number,
    targetTotal: number | undefined,
  ): Transaction {
    const isAnchor = tx.id === anchorTx.id;
    const shouldUpdateDirection = changed.direction && (isAnchor || tx.direction === baseRule.direction);
    const txNextDirection = shouldUpdateDirection ? draft.transaction.direction : tx.direction;
    const shouldUpdateAccount = changed.accountId && (isAnchor || tx.accountId === baseRule.accountId);

    const nextDescription =
      changed.description && (isAnchor || tx.description === baseRule.description)
        ? draft.transaction.description
        : tx.description;
    const nextValue = changed.value && (isAnchor || tx.value === baseRule.value) ? draft.value : tx.value;
    const nextTypeId =
      shouldUpdateDirection || (changed.typeId && (isAnchor || tx.typeId === baseRule.typeId))
        ? draft.transaction.typeId
        : tx.typeId;
    const nextAccountId = shouldUpdateAccount ? draft.transaction.accountId : tx.accountId;
    const nextCurrency =
      shouldUpdateAccount || (changed.currency && (isAnchor || tx.currency === baseRule.currency))
        ? draft.transaction.currency
        : tx.currency;
    const nextPaymentMethodId =
      txNextDirection === 'income'
        ? undefined
        : shouldUpdateDirection ||
            shouldUpdateAccount ||
            (changed.paymentMethodId &&
              (isAnchor || (tx.paymentMethodId ?? undefined) === (baseRule.paymentMethodId ?? undefined)))
          ? draft.transaction.paymentMethodId
          : tx.paymentMethodId;

    let nextDate = tx.date;
    if (changed.date) {
      if (isAnchor) {
        nextDate = draft.startDate;
      } else {
        const expectedOldDate = addMonthsClamped(baseRule.startDate, origIter - 1);
        if (toLocalDateString(tx.date) === toLocalDateString(expectedOldDate)) {
          nextDate = addMonthsClamped(targetRule.startDate, newIter - 1);
        }
      }
    }

    return {
      ...tx,
      description: nextDescription,
      value: nextValue,
      direction: txNextDirection,
      typeId: nextTypeId,
      accountId: nextAccountId,
      currency: nextCurrency,
      ...(nextPaymentMethodId ? { paymentMethodId: nextPaymentMethodId } : { paymentMethodId: undefined }),
      date: nextDate,
      recurring: {
        ruleId: targetRule.id,
        iteration: newIter,
        ...(targetTotal !== undefined ? { total: targetTotal } : {}),
        frequency: targetRule.frequency,
      },
    };
  }

  function patchTargetSeries(
    targetTxs: Transaction[],
    targetRule: RecurringRule,
    baseIterOffset: number,
    shouldExtendTail: boolean,
  ): Transaction[] {
    const targetHorizon =
      targetRule.limit.kind === 'count'
        ? Math.min(MAX_RECURRING_COUNT, Math.max(1, Math.trunc(targetRule.limit.count)))
        : RECURRING_PROJECTION_MONTHS;
    const targetTotal = targetRule.limit.kind === 'count' ? targetHorizon : undefined;

    if (targetTxs.length === 0) {
      return buildRecurringTransactions(targetRule, () => generateId());
    }

    const patched: Transaction[] = [];
    let maxExistingNewIter = 0;

    for (let idx = 0; idx < targetTxs.length; idx++) {
      const tx = targetTxs[idx];
      const origIter = tx.recurring?.iteration ?? idx + 1 + baseIterOffset;
      const newIter = Math.max(1, origIter - baseIterOffset);
      if (newIter > maxExistingNewIter) {
        maxExistingNewIter = newIter;
      }
      if (newIter <= targetHorizon) {
        patched.push(patchOccurrence(tx, targetRule, origIter, newIter, targetTotal));
      }
    }

    if (shouldExtendTail && targetHorizon > maxExistingNewIter) {
      for (let newIter = maxExistingNewIter + 1; newIter <= targetHorizon; newIter++) {
        patched.push({
          id: generateId(),
          date: addMonthsClamped(targetRule.startDate, newIter - 1),
          description: targetRule.description,
          typeId: targetRule.typeId,
          direction: targetRule.direction,
          value: targetRule.value,
          currency: targetRule.currency,
          accountId: targetRule.accountId,
          ...(targetRule.paymentMethodId ? { paymentMethodId: targetRule.paymentMethodId } : {}),
          recurring: {
            ruleId: targetRule.id,
            iteration: newIter,
            ...(targetTotal !== undefined ? { total: targetTotal } : {}),
            frequency: targetRule.frequency,
          },
        });
      }
    }

    return patched;
  }

  if (scope === 'this-and-future') {
    const isRuleAnchor = anchorTx.id.startsWith('__rule_');
    const todayStr = toLocalDateString(today);
    const splitAnchor = isRuleAnchor ? sortedRuleTxs.find(t => toLocalDateString(t.date) >= todayStr) : anchorTx;
    const anchorDateStr = splitAnchor ? toLocalDateString(splitAnchor.date) : todayStr;
    const cutoffDate = splitAnchor ? splitAnchor.date : today;
    const priorTxs = sortedRuleTxs.filter(t => toLocalDateString(t.date) < anchorDateStr);
    const futureTxs = sortedRuleTxs.filter(t => toLocalDateString(t.date) >= anchorDateStr);
    const priorSlotOffset = resolvePriorOccurrenceOffset(priorTxs.length, splitAnchor?.recurring?.iteration);
    const nextLimit = resolveThisAndFutureLimit(draft.limit, originalRule, priorSlotOffset);
    const nextStartDate = changed.date
      ? isRuleAnchor && priorSlotOffset > 0 && toLocalDateString(draft.startDate) < anchorDateStr
        ? addMonthsClamped(draft.startDate, priorSlotOffset)
        : draft.startDate
      : priorSlotOffset > 0
        ? addMonthsClamped(baseRule.startDate, priorSlotOffset)
        : baseRule.startDate;

    if (priorTxs.length > 0) {
      const canceledOldRule: RecurringRule = {
        ...baseRule,
        status: 'canceled',
        canceledAt: cutoffDate,
      };
      const newRule: RecurringRule = {
        ...mergedTemplate,
        id: generateRuleId(),
        startDate: nextStartDate,
        frequency: draft.frequency,
        limit: nextLimit,
        status: 'active',
        createdAt: today,
      };
      return {
        upsertRules: [canceledOldRule, newRule],
        deleteTransactionIds: futureTxs.map(t => t.id),
        upsertTransactions: patchTargetSeries(
          futureTxs,
          newRule,
          priorSlotOffset,
          changed.limit || newRule.limit.kind === 'infinite',
        ),
      };
    }

    const updatedRule: RecurringRule = {
      ...mergedTemplate,
      id: ruleId,
      startDate: nextStartDate,
      frequency: draft.frequency,
      limit: nextLimit,
      status: 'active',
      createdAt: baseRule.createdAt,
    };
    return {
      upsertRules: [updatedRule],
      deleteTransactionIds: sortedRuleTxs.map(t => t.id),
      upsertTransactions: patchTargetSeries(
        sortedRuleTxs,
        updatedRule,
        priorSlotOffset,
        changed.limit || updatedRule.limit.kind === 'infinite',
      ),
    };
  }

  // scope === 'all'
  const earliestTx = sortedRuleTxs[0];
  const leadingGapCount = earliestTx ? Math.max(0, (earliestTx.recurring?.iteration ?? 1) - 1) : 0;
  const baseStartDate = leadingGapCount > 0 && earliestTx ? earliestTx.date : baseRule.startDate;
  const resolvedStartDate = changed.date
    ? resolveAllScopeStartDate(baseStartDate, anchorTx.date, draft.startDate)
    : baseStartDate;
  const resolvedLimit = resolveThisAndFutureLimit(draft.limit, originalRule, leadingGapCount);

  const updatedRule: RecurringRule = {
    ...mergedTemplate,
    id: ruleId,
    startDate: resolvedStartDate,
    frequency: draft.frequency,
    limit: resolvedLimit,
    status: 'active',
    createdAt: baseRule.createdAt,
  };
  return {
    upsertRules: [updatedRule],
    deleteTransactionIds: sortedRuleTxs.map(t => t.id),
    upsertTransactions: patchTargetSeries(sortedRuleTxs, updatedRule, leadingGapCount, changed.limit),
  };
}
