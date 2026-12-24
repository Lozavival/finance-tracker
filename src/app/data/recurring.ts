import { addDays, addMonthsClamped, addYearsClamped, diffCalendarDays, toLocalDateString } from './dates';
import type { Transaction, TransactionDirection, TransactionDraft } from './transactions';

import { type SupportedCurrency } from '@/i18n/types';
import { logger } from '../lib/logger';

const recurringLogger = logger.child('Recurring');

export const RECURRING_PROJECTION_MONTHS = 24;
export const MAX_RECURRING_COUNT = 732;
export const DEFAULT_RECURRENCE_INTERVAL = 1;
export const MAX_RECURRENCE_INTERVAL = 99;

export const RECURRENCE_FREQUENCIES = ['daily', 'weekly', 'monthly', 'yearly'] as const;
export type RecurrenceFrequency = (typeof RECURRENCE_FREQUENCIES)[number];

export const RECURRING_SCOPES = ['only-this', 'this-and-future', 'all'] as const;
export type RecurringScope = (typeof RECURRING_SCOPES)[number];

export type RecurrenceLimit = { kind: 'infinite' } | { kind: 'count'; count: number } | { kind: 'until'; until: Date };

export type RecurringRule = {
  id: string;
  description: string;
  value: number; // amount per occurrence in integer cents
  currency: SupportedCurrency;
  direction: TransactionDirection;
  typeId: string;
  accountId: string;
  paymentMethodId?: string;
  startDate: Date;
  frequency: RecurrenceFrequency;
  interval: number; // integer >= 1 (e.g., 2 + 'weekly' = biweekly)
  limit: RecurrenceLimit;
  status: 'active' | 'canceled';
  createdAt: Date;
  canceledAt?: Date;
};

export type RecurringInfo = {
  ruleId: string;
  iteration: number; // 1-based index (1, 2, 3...)
  total?: number; // total count if fixed count; undefined if infinite or until
  frequency: RecurrenceFrequency;
  interval?: number; // defaults to 1 if omitted
  until?: Date; // inclusive end date when limit.kind === 'until'
};

export function normalizeRecurrenceInterval(interval?: number): number {
  if (typeof interval !== 'number' || !Number.isFinite(interval)) {
    return DEFAULT_RECURRENCE_INTERVAL;
  }
  return Math.min(MAX_RECURRENCE_INTERVAL, Math.max(1, Math.trunc(interval)));
}

/**
 * Advances a recurrence start date by `step` occurrences of `(frequency, interval)`,
 * anchoring relative to `startDate` so month-end and leap-day clamping stay consistent
 * (e.g., Jan 31 -> Feb 28 -> Mar 31).
 */
export function advanceRecurringDate(
  startDate: Date,
  frequency: RecurrenceFrequency,
  interval: number,
  step: number,
): Date {
  const safeInterval = normalizeRecurrenceInterval(interval);
  const delta = step * safeInterval;
  if (delta === 0) {
    return new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate(), 0, 0, 0, 0);
  }
  switch (frequency) {
    case 'daily':
      return addDays(startDate, delta);
    case 'weekly':
      return addDays(startDate, delta * 7);
    case 'yearly':
      return addYearsClamped(startDate, delta);
    case 'monthly':
    default:
      return addMonthsClamped(startDate, delta);
  }
}

export function isSameRecurrenceLimit(a: RecurrenceLimit, b: RecurrenceLimit): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === 'count' && b.kind === 'count') return a.count === b.count;
  if (a.kind === 'until' && b.kind === 'until') return toLocalDateString(a.until) === toLocalDateString(b.until);
  return true;
}

/**
 * Computes how many occurrences fit within the forward horizon or inclusive `until` date,
 * bounded by `MAX_RECURRING_COUNT`.
 */
export function resolveRuleHorizonCount(
  startDate: Date,
  frequency: RecurrenceFrequency,
  interval: number,
  limit: RecurrenceLimit,
  horizonMonths = RECURRING_PROJECTION_MONTHS,
): number {
  if (limit.kind === 'count') {
    const rawCount = limit.count;
    return Number.isFinite(rawCount) ? Math.min(MAX_RECURRING_COUNT, Math.max(1, Math.trunc(rawCount))) : 1;
  }

  const safeInterval = normalizeRecurrenceInterval(interval);
  if (limit.kind === 'until') {
    const untilDateStr = toLocalDateString(limit.until);
    let count = 0;
    while (count < MAX_RECURRING_COUNT) {
      const txDate = advanceRecurringDate(startDate, frequency, safeInterval, count);
      if (toLocalDateString(txDate) > untilDateStr) {
        break;
      }
      count++;
    }
    return count;
  }

  // infinite: project forward over a calendar horizon of `horizonMonths` months
  const horizonEndStr = toLocalDateString(addMonthsClamped(startDate, horizonMonths));
  let count = 0;
  while (count < MAX_RECURRING_COUNT) {
    const txDate = advanceRecurringDate(startDate, frequency, safeInterval, count);
    if (toLocalDateString(txDate) >= horizonEndStr) {
      break;
    }
    count++;
  }
  return Math.max(1, count);
}

/**
 * Computes the calendar date of a finite recurring rule's final scheduled occurrence.
 * Returns `null` for `infinite` rules.
 */
export function getRecurringRuleLastDate(rule: RecurringRule): Date | null {
  if (rule.limit.kind === 'infinite') {
    return null;
  }
  const safeInterval = normalizeRecurrenceInterval(rule.interval);
  const count = resolveRuleHorizonCount(rule.startDate, rule.frequency, safeInterval, rule.limit);
  if (count <= 0) {
    return rule.limit.kind === 'until' ? rule.limit.until : null;
  }
  return advanceRecurringDate(rule.startDate, rule.frequency, safeInterval, count - 1);
}

/**
 * Returns `true` when an active finite recurring rule's final scheduled occurrence
 * falls strictly before `today` (local calendar day comparison).
 * Canceled and infinite rules always return `false`.
 */
export function isRecurringRuleEnded(rule: RecurringRule, today = new Date()): boolean {
  if (rule.status !== 'active') {
    return false;
  }
  const lastDate = getRecurringRuleLastDate(rule);
  if (!lastDate) {
    return false;
  }
  return toLocalDateString(lastDate) < toLocalDateString(today);
}

/**
 * Builds the `RecurringInfo` metadata attached to each occurrence of a rule.
 */
export function buildRecurringInfo(rule: RecurringRule, iteration: number, total?: number): RecurringInfo {
  const interval = normalizeRecurrenceInterval(rule.interval);
  return {
    ruleId: rule.id,
    iteration,
    ...(total !== undefined ? { total } : {}),
    frequency: rule.frequency,
    interval,
    ...(rule.limit.kind === 'until' ? { until: rule.limit.until } : {}),
  };
}

/**
 * Generates transaction instances for a recurring rule.
 * - `count`: generates exactly `rule.limit.count` occurrences (clamped to `1..MAX_RECURRING_COUNT`).
 * - `until`: generates all occurrences on or before `rule.limit.until` (inclusive, capped at `MAX_RECURRING_COUNT`).
 * - `infinite`: generates occurrences falling strictly before `addMonthsClamped(startDate, horizonMonths)`
 *   (default 24 months, capped at `MAX_RECURRING_COUNT`).
 */
export function buildRecurringTransactions(
  rule: RecurringRule,
  generateId: (index: number) => string,
  horizonMonths = RECURRING_PROJECTION_MONTHS,
): Transaction[] {
  const safeInterval = normalizeRecurrenceInterval(rule.interval);
  const count = resolveRuleHorizonCount(rule.startDate, rule.frequency, safeInterval, rule.limit, horizonMonths);
  const total = rule.limit.kind === 'count' ? count : undefined;
  const transactions: Transaction[] = [];

  for (let i = 0; i < count; i++) {
    const txDate = advanceRecurringDate(rule.startDate, rule.frequency, safeInterval, i);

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
      recurring: buildRecurringInfo(rule, i + 1, total),
    });
  }

  recurringLogger.debug('buildRecurringTransactions generated instances', {
    ruleId: rule.id,
    frequency: rule.frequency,
    interval: safeInterval,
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
 * Preserves `originalStartDate` if the anchor date was not changed, shifts it by the appropriate
 * calendar delta for the recurrence frequency if changed mid-series, or uses `editedDate` directly
 * when editing the first occurrence.
 */
export function resolveAllScopeStartDate(
  originalStartDate: Date,
  anchorDate: Date,
  editedDate: Date,
  frequency: RecurrenceFrequency = 'monthly',
): Date {
  if (toLocalDateString(anchorDate) === toLocalDateString(originalStartDate)) {
    return editedDate;
  }
  if (toLocalDateString(editedDate) === toLocalDateString(anchorDate)) {
    return originalStartDate;
  }
  if (frequency === 'daily' || frequency === 'weekly') {
    const dayDelta = diffCalendarDays(anchorDate, editedDate);
    return addDays(originalStartDate, dayDelta);
  }
  if (frequency === 'yearly') {
    const yearDelta = editedDate.getFullYear() - anchorDate.getFullYear();
    const shiftedYear = originalStartDate.getFullYear() + yearDelta;
    const targetMonth = editedDate.getMonth();
    const lastDay = new Date(shiftedYear, targetMonth + 1, 0).getDate();
    return new Date(shiftedYear, targetMonth, Math.min(editedDate.getDate(), lastDay), 0, 0, 0, 0);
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
 * For `'until'` and `'infinite'` limits, returns `draftLimit` unchanged.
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
    frequency: fallbackRef.recurring?.frequency ?? 'monthly',
    interval: normalizeRecurrenceInterval(fallbackRef.recurring?.interval),
    limit: draft.limit,
    status: 'active',
    createdAt: today,
  };

  const baseInterval = normalizeRecurrenceInterval(baseRule.interval);
  const draftInterval = normalizeRecurrenceInterval(draft.interval);

  const changed = {
    description: draft.transaction.description !== anchorTx.description,
    value: draft.value !== anchorTx.value,
    direction: draft.transaction.direction !== anchorTx.direction,
    typeId: draft.transaction.typeId !== anchorTx.typeId,
    accountId: draft.transaction.accountId !== anchorTx.accountId,
    currency: draft.transaction.currency !== anchorTx.currency,
    paymentMethodId: (draft.transaction.paymentMethodId ?? undefined) !== (anchorTx.paymentMethodId ?? undefined),
    date: toLocalDateString(draft.startDate) !== toLocalDateString(anchorTx.date),
    frequency: draft.frequency !== baseRule.frequency,
    interval: draftInterval !== baseInterval,
    limit: !isSameRecurrenceLimit(draft.limit, baseRule.limit),
  };

  const scheduleChanged = changed.date || changed.frequency || changed.interval;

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
    if (scheduleChanged) {
      if (isAnchor && !changed.frequency && !changed.interval) {
        nextDate = draft.startDate;
      } else {
        const expectedOldDate = advanceRecurringDate(
          baseRule.startDate,
          baseRule.frequency,
          baseInterval,
          origIter - 1,
        );
        if (isAnchor || toLocalDateString(tx.date) === toLocalDateString(expectedOldDate)) {
          nextDate = advanceRecurringDate(targetRule.startDate, targetRule.frequency, targetRule.interval, newIter - 1);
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
      recurring: buildRecurringInfo(targetRule, newIter, targetTotal),
    };
  }

  function patchTargetSeries(
    targetTxs: Transaction[],
    targetRule: RecurringRule,
    baseIterOffset: number,
    shouldExtendTail: boolean,
  ): Transaction[] {
    const targetHorizon = resolveRuleHorizonCount(
      targetRule.startDate,
      targetRule.frequency,
      targetRule.interval,
      targetRule.limit,
    );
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
          date: advanceRecurringDate(targetRule.startDate, targetRule.frequency, targetRule.interval, newIter - 1),
          description: targetRule.description,
          typeId: targetRule.typeId,
          direction: targetRule.direction,
          value: targetRule.value,
          currency: targetRule.currency,
          accountId: targetRule.accountId,
          ...(targetRule.paymentMethodId ? { paymentMethodId: targetRule.paymentMethodId } : {}),
          recurring: buildRecurringInfo(targetRule, newIter, targetTotal),
        });
      }
    }

    return patched;
  }

  const shouldExtendAll = changed.limit || changed.frequency || changed.interval;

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
    let nextStartDate: Date;
    if (changed.date) {
      if (isRuleAnchor && priorSlotOffset > 0 && toLocalDateString(draft.startDate) < anchorDateStr) {
        if (changed.frequency || changed.interval) {
          let step = 0;
          let candidate = draft.startDate;
          while (step < MAX_RECURRING_COUNT && toLocalDateString(candidate) < anchorDateStr) {
            step++;
            candidate = advanceRecurringDate(draft.startDate, draft.frequency, draftInterval, step);
          }
          nextStartDate = candidate;
        } else {
          nextStartDate = advanceRecurringDate(draft.startDate, draft.frequency, draftInterval, priorSlotOffset);
        }
      } else {
        nextStartDate = draft.startDate;
      }
    } else {
      nextStartDate =
        priorSlotOffset > 0
          ? advanceRecurringDate(baseRule.startDate, baseRule.frequency, baseInterval, priorSlotOffset)
          : baseRule.startDate;
    }

    const isUntilBeforeNextStart =
      nextLimit.kind === 'until' && toLocalDateString(nextLimit.until) < toLocalDateString(nextStartDate);

    if (priorTxs.length > 0) {
      const canceledOldRule: RecurringRule = {
        ...baseRule,
        status: 'canceled',
        canceledAt: cutoffDate,
      };
      if (isUntilBeforeNextStart) {
        return {
          upsertRules: [canceledOldRule],
          deleteTransactionIds: futureTxs.map(t => t.id),
          upsertTransactions: [],
        };
      }
      const newRule: RecurringRule = {
        ...mergedTemplate,
        id: generateRuleId(),
        startDate: nextStartDate,
        frequency: draft.frequency,
        interval: draftInterval,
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
          shouldExtendAll || newRule.limit.kind === 'infinite',
        ),
      };
    }

    if (isUntilBeforeNextStart) {
      const canceledRule: RecurringRule = {
        ...mergedTemplate,
        id: ruleId,
        startDate: nextStartDate,
        frequency: draft.frequency,
        interval: draftInterval,
        limit: nextLimit,
        status: 'canceled',
        createdAt: baseRule.createdAt,
        canceledAt: cutoffDate,
      };
      return {
        upsertRules: [canceledRule],
        deleteTransactionIds: sortedRuleTxs.map(t => t.id),
        upsertTransactions: [],
      };
    }

    const updatedRule: RecurringRule = {
      ...mergedTemplate,
      id: ruleId,
      startDate: nextStartDate,
      frequency: draft.frequency,
      interval: draftInterval,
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
        shouldExtendAll || updatedRule.limit.kind === 'infinite',
      ),
    };
  }

  // scope === 'all'
  const earliestTx = sortedRuleTxs[0];
  const leadingGapCount = earliestTx ? Math.max(0, (earliestTx.recurring?.iteration ?? 1) - 1) : 0;
  const baseStartDate = leadingGapCount > 0 && earliestTx ? earliestTx.date : baseRule.startDate;
  const resolvedStartDate = changed.date
    ? resolveAllScopeStartDate(baseStartDate, anchorTx.date, draft.startDate, draft.frequency)
    : baseStartDate;
  const resolvedLimit = resolveThisAndFutureLimit(draft.limit, originalRule, leadingGapCount);

  const updatedRule: RecurringRule = {
    ...mergedTemplate,
    id: ruleId,
    startDate: resolvedStartDate,
    frequency: draft.frequency,
    interval: draftInterval,
    limit: resolvedLimit,
    status: 'active',
    createdAt: baseRule.createdAt,
  };
  return {
    upsertRules: [updatedRule],
    deleteTransactionIds: sortedRuleTxs.map(t => t.id),
    upsertTransactions: patchTargetSeries(sortedRuleTxs, updatedRule, leadingGapCount, shouldExtendAll),
  };
}
