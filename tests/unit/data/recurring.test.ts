import { describe, it, expect } from 'vitest';
import {
  advanceRecurringDate,
  buildRecurringTransactions,
  findRecurringSeries,
  formatRecurringLabel,
  getRecurringRuleLastDate,
  isRecurringRuleEnded,
  MAX_RECURRING_COUNT,
  planRecurringEdit,
  RECURRING_PROJECTION_MONTHS,
  resolveAllScopeStartDate,
  resolvePriorOccurrenceOffset,
  resolveThisAndFutureLimit,
  type RecurringRule,
} from '@/data/recurring';
import { parseLocalDate, toLocalDateString } from '@/data/dates';
import type { Transaction } from '@/data/transactions';

describe('Recurring Rules Engine', () => {
  const baseRule: RecurringRule = {
    id: 'rule-netflix',
    description: 'Netflix Subscription',
    value: 1999, // $19.99
    currency: 'USD',
    direction: 'expense',
    typeId: 'entertainment',
    accountId: 'test-checking',
    paymentMethodId: 'debit',
    startDate: parseLocalDate('2026-01-15'),
    frequency: 'monthly',
    interval: 1,
    limit: { kind: 'infinite' },
    status: 'active',
    createdAt: parseLocalDate('2026-01-01'),
  };

  describe('buildRecurringTransactions', () => {
    it('caps infinite recurring rules at RECURRING_PROJECTION_MONTHS (24 months)', () => {
      const txs = buildRecurringTransactions(baseRule, i => `tx-netflix-${i}`);
      expect(txs).toHaveLength(RECURRING_PROJECTION_MONTHS);
      expect(txs[0].id).toBe('tx-netflix-0');
      expect(toLocalDateString(txs[0].date)).toBe('2026-01-15');
      expect(txs[0].recurring).toEqual({
        ruleId: 'rule-netflix',
        iteration: 1,
        frequency: 'monthly',
        interval: 1,
      });

      // 24th month date
      expect(toLocalDateString(txs[23].date)).toBe('2027-12-15');
      expect(txs[23].recurring?.iteration).toBe(24);
    });

    it('generates exact count when limit is count-based', () => {
      const fixedRule: RecurringRule = {
        ...baseRule,
        limit: { kind: 'count', count: 6 },
      };

      const txs = buildRecurringTransactions(fixedRule, i => `tx-fixed-${i}`);
      expect(txs).toHaveLength(6);
      expect(txs[5].recurring).toEqual({
        ruleId: 'rule-netflix',
        iteration: 6,
        total: 6,
        frequency: 'monthly',
        interval: 1,
      });
      expect(toLocalDateString(txs[5].date)).toBe('2026-06-15');
    });

    it('stops generating transactions on or after canceledAt date', () => {
      const canceledRule: RecurringRule = {
        ...baseRule,
        status: 'canceled',
        canceledAt: parseLocalDate('2026-04-01'),
      };

      // Starts Jan 15, Feb 15, Mar 15. Apr 15 is >= 2026-04-01, so only 3 occurrences generated
      const txs = buildRecurringTransactions(canceledRule, i => `tx-canceled-${i}`);
      expect(txs).toHaveLength(3);
      expect(toLocalDateString(txs[0].date)).toBe('2026-01-15');
      expect(toLocalDateString(txs[1].date)).toBe('2026-02-15');
      expect(toLocalDateString(txs[2].date)).toBe('2026-03-15');
    });

    it('clamps monthly recurrence across variable length months (Jan 31)', () => {
      const endMonthRule: RecurringRule = {
        ...baseRule,
        startDate: parseLocalDate('2026-01-31'),
        limit: { kind: 'count', count: 4 },
      };

      const txs = buildRecurringTransactions(endMonthRule, i => `tx-end-${i}`);
      expect(txs).toHaveLength(4);
      expect(toLocalDateString(txs[0].date)).toBe('2026-01-31');
      expect(toLocalDateString(txs[1].date)).toBe('2026-02-28'); // Feb clamped
      expect(toLocalDateString(txs[2].date)).toBe('2026-03-31');
      expect(toLocalDateString(txs[3].date)).toBe('2026-04-30'); // Apr clamped
    });

    it('caps huge or non-finite count limits at MAX_RECURRING_COUNT', () => {
      const hugeRule: RecurringRule = {
        ...baseRule,
        limit: { kind: 'count', count: 10_000_000 },
      };
      const hugeTxs = buildRecurringTransactions(hugeRule, i => `tx-huge-${i}`);
      expect(hugeTxs).toHaveLength(MAX_RECURRING_COUNT);
      expect(hugeTxs[0].recurring?.total).toBe(MAX_RECURRING_COUNT);

      const nanRule: RecurringRule = {
        ...baseRule,
        limit: { kind: 'count', count: Number.NaN },
      };
      const nanTxs = buildRecurringTransactions(nanRule, i => `tx-nan-${i}`);
      expect(nanTxs).toHaveLength(1);
    });
  });

  describe('findRecurringSeries', () => {
    it('finds and sorts all transactions belonging to a recurring rule', () => {
      const txs: Transaction[] = [
        {
          id: 'tx-2',
          date: parseLocalDate('2026-02-15'),
          description: 'Sub',
          typeId: 'ent',
          direction: 'expense',
          value: 1000,
          currency: 'USD',
          accountId: 'acc-1',
          recurring: { ruleId: 'rule-sub', iteration: 2, frequency: 'monthly' },
        },
        {
          id: 'tx-1',
          date: parseLocalDate('2026-01-15'),
          description: 'Sub',
          typeId: 'ent',
          direction: 'expense',
          value: 1000,
          currency: 'USD',
          accountId: 'acc-1',
          recurring: { ruleId: 'rule-sub', iteration: 1, frequency: 'monthly' },
        },
      ];

      const found = findRecurringSeries(txs, txs[0]);
      expect(found).toHaveLength(2);
      expect(found![0].id).toBe('tx-1');
      expect(found![1].id).toBe('tx-2');

      const nonRecurringTx: Transaction = {
        id: 'tx-other',
        date: parseLocalDate('2026-01-10'),
        description: 'Other',
        typeId: 'food',
        direction: 'expense',
        value: 500,
        currency: 'USD',
        accountId: 'acc-1',
      };
      expect(findRecurringSeries(txs, nonRecurringTx)).toBeNull();

      const missingRuleTx: Transaction = {
        ...txs[0],
        recurring: { ruleId: 'rule-missing', iteration: 1, frequency: 'monthly' },
      };
      expect(findRecurringSeries(txs, missingRuleTx)).toBeNull();
    });
  });

  describe('formatRecurringLabel', () => {
    it('formats infinite recurring rules with default label', () => {
      expect(formatRecurringLabel({ ruleId: 'r', iteration: 3, frequency: 'monthly' })).toBe('Monthly');
    });

    it('formats count-limited recurring rules with iteration fraction', () => {
      expect(formatRecurringLabel({ ruleId: 'r', iteration: 3, total: 12, frequency: 'monthly' })).toBe(
        '3/12 • Monthly',
      );
    });
  });

  describe('resolveAllScopeStartDate', () => {
    it('uses editedDate directly when editing the first occurrence', () => {
      const original = parseLocalDate('2026-01-15');
      const anchor = parseLocalDate('2026-01-15');
      const edited = parseLocalDate('2026-02-20');
      expect(toLocalDateString(resolveAllScopeStartDate(original, anchor, edited))).toBe('2026-02-20');
    });

    it('preserves originalStartDate when mid-series anchor date is unchanged', () => {
      const original = parseLocalDate('2026-01-15');
      const anchor = parseLocalDate('2026-04-15');
      const edited = parseLocalDate('2026-04-15');
      expect(toLocalDateString(resolveAllScopeStartDate(original, anchor, edited))).toBe('2026-01-15');
    });

    it('shifts originalStartDate by month delta and sets new day-of-month (clamped)', () => {
      const original = parseLocalDate('2026-01-31');
      const anchor = parseLocalDate('2026-02-28');
      const edited = parseLocalDate('2026-03-31');
      // monthDelta = +1 (Feb -> Mar) => Feb 2026, day 31 clamped to Feb 28
      expect(toLocalDateString(resolveAllScopeStartDate(original, anchor, edited))).toBe('2026-02-28');
    });
  });

  describe('resolveThisAndFutureLimit', () => {
    it('subtracts priorCount when original count limit is unchanged', () => {
      expect(resolveThisAndFutureLimit({ kind: 'count', count: 12 }, { ...baseRule, limit: { kind: 'count', count: 12 } }, 4)).toEqual({
        kind: 'count',
        count: 8,
      });
    });

    it('honors explicitly modified count limit or infinite limit', () => {
      expect(resolveThisAndFutureLimit({ kind: 'count', count: 6 }, { ...baseRule, limit: { kind: 'count', count: 12 } }, 4)).toEqual({
        kind: 'count',
        count: 6,
      });
      expect(resolveThisAndFutureLimit({ kind: 'infinite' }, baseRule, 4)).toEqual({ kind: 'infinite' });
    });
  });

  describe('resolvePriorOccurrenceOffset', () => {
    it('uses the larger of remaining prior rows and (anchorIteration - 1)', () => {
      expect(resolvePriorOccurrenceOffset(0, 1)).toBe(0);
      expect(resolvePriorOccurrenceOffset(0, 2)).toBe(1);
      expect(resolvePriorOccurrenceOffset(1, 3)).toBe(2);
      expect(resolvePriorOccurrenceOffset(2, undefined)).toBe(2);
    });
  });

  describe('planRecurringEdit (Clean Field-Patching + Policy 2)', () => {
    const fixedRule: RecurringRule = {
      ...baseRule,
      description: 'Gym',
      value: 5000,
      startDate: parseLocalDate('2026-01-15'),
      limit: { kind: 'count', count: 3 },
    };

    function makeSeries(rule: RecurringRule): Transaction[] {
      return buildRecurringTransactions(rule, i => `tx-${i + 1}`);
    }

    let nextId = 100;
    const genId = () => `tx-new-${++nextId}`;

    it('keeps recurring metadata intact on only-this edits', () => {
      const series = makeSeries(fixedRule);
      const plan = planRecurringEdit({
        draft: {
          kind: 'recurring',
          startDate: parseLocalDate('2026-02-18'),
          value: 7500,
          frequency: 'monthly',
          limit: fixedRule.limit,
          transaction: {
            description: 'Gym Feb',
            direction: 'expense',
            typeId: fixedRule.typeId,
            accountId: fixedRule.accountId,
            currency: fixedRule.currency,
            paymentMethodId: fixedRule.paymentMethodId,
          },
        },
        ruleId: fixedRule.id,
        scope: 'only-this',
        anchorTx: series[1],
        originalRule: fixedRule,
        ruleTransactions: series,
        today: parseLocalDate('2026-01-20'),
        generateId: genId,
      });

      expect(plan.upsertRules).toHaveLength(0);
      expect(plan.deleteTransactionIds).toEqual([series[1].id]);
      expect(plan.upsertTransactions).toHaveLength(1);
      expect(plan.upsertTransactions[0].recurring).toEqual(series[1].recurring);
      expect(toLocalDateString(plan.upsertTransactions[0].date)).toBe('2026-02-18');
    });

    it('preserves custom date on Feb when changing title via all (Google Calendar behavior)', () => {
      const series = makeSeries(fixedRule);
      series[1] = { ...series[1], date: parseLocalDate('2026-02-18') };

      const plan = planRecurringEdit({
        draft: {
          kind: 'recurring',
          startDate: series[0].date,
          value: fixedRule.value,
          frequency: 'monthly',
          limit: fixedRule.limit,
          transaction: {
            description: 'Fitness',
            direction: 'expense',
            typeId: fixedRule.typeId,
            accountId: fixedRule.accountId,
            currency: fixedRule.currency,
            paymentMethodId: fixedRule.paymentMethodId,
          },
        },
        ruleId: fixedRule.id,
        scope: 'all',
        anchorTx: series[0],
        originalRule: fixedRule,
        ruleTransactions: series,
        today: parseLocalDate('2026-01-20'),
        generateId: genId,
      });

      expect(plan.upsertTransactions.map(t => t.description)).toEqual(['Fitness', 'Fitness', 'Fitness']);
      expect(plan.upsertTransactions.map(t => toLocalDateString(t.date))).toEqual([
        '2026-01-15',
        '2026-02-18',
        '2026-03-15',
      ]);
      expect(plan.upsertTransactions[1].recurring?.iteration).toBe(2);
    });

    it('protects previously customized value on the same field under Policy 2', () => {
      const series = makeSeries(fixedRule);
      series[1] = { ...series[1], value: 7500 }; // Feb customized to $75

      const plan = planRecurringEdit({
        draft: {
          kind: 'recurring',
          startDate: series[0].date,
          value: 6000, // Change Jan from $50 -> $60 across all
          frequency: 'monthly',
          limit: fixedRule.limit,
          transaction: {
            description: fixedRule.description,
            direction: 'expense',
            typeId: fixedRule.typeId,
            accountId: fixedRule.accountId,
            currency: fixedRule.currency,
            paymentMethodId: fixedRule.paymentMethodId,
          },
        },
        ruleId: fixedRule.id,
        scope: 'all',
        anchorTx: series[0],
        originalRule: fixedRule,
        ruleTransactions: series,
        today: parseLocalDate('2026-01-20'),
        generateId: genId,
      });

      expect(plan.upsertRules[0].value).toBe(6000);
      expect(plan.upsertTransactions.map(t => t.value)).toEqual([6000, 7500, 6000]);
    });

    it('does not leak customized anchor fields into the rule when editing only title from a customized anchor', () => {
      const series = makeSeries(fixedRule);
      series[1] = { ...series[1], date: parseLocalDate('2026-02-18'), value: 7500 };

      const plan = planRecurringEdit({
        draft: {
          kind: 'recurring',
          startDate: series[1].date,
          value: 7500,
          frequency: 'monthly',
          limit: fixedRule.limit,
          transaction: {
            description: 'Fitness',
            direction: 'expense',
            typeId: fixedRule.typeId,
            accountId: fixedRule.accountId,
            currency: fixedRule.currency,
            paymentMethodId: fixedRule.paymentMethodId,
          },
        },
        ruleId: fixedRule.id,
        scope: 'all',
        anchorTx: series[1],
        originalRule: fixedRule,
        ruleTransactions: series,
        today: parseLocalDate('2026-01-20'),
        generateId: genId,
      });

      expect(plan.upsertRules[0].value).toBe(5000);
      expect(toLocalDateString(plan.upsertRules[0].startDate)).toBe('2026-01-15');
      expect(plan.upsertTransactions.map(t => t.value)).toEqual([5000, 7500, 5000]);
      expect(plan.upsertTransactions.map(t => toLocalDateString(t.date))).toEqual([
        '2026-01-15',
        '2026-02-18',
        '2026-03-15',
      ]);
    });

    it('shifts uncustomized dates on all while keeping custom-moved dates intact, and expands/shrinks counts cleanly', () => {
      const series = makeSeries(fixedRule);
      series[1] = { ...series[1], date: parseLocalDate('2026-02-18'), value: 7500 };

      const expanded = planRecurringEdit({
        draft: {
          kind: 'recurring',
          startDate: parseLocalDate('2026-01-20'),
          value: fixedRule.value,
          frequency: 'monthly',
          limit: { kind: 'count', count: 4 },
          transaction: {
            description: fixedRule.description,
            direction: 'expense',
            typeId: fixedRule.typeId,
            accountId: fixedRule.accountId,
            currency: fixedRule.currency,
            paymentMethodId: fixedRule.paymentMethodId,
          },
        },
        ruleId: fixedRule.id,
        scope: 'all',
        anchorTx: series[0],
        originalRule: fixedRule,
        ruleTransactions: series,
        today: parseLocalDate('2026-01-20'),
        generateId: genId,
      });

      expect(expanded.upsertTransactions).toHaveLength(4);
      expect(expanded.upsertTransactions.map(t => toLocalDateString(t.date))).toEqual([
        '2026-01-20',
        '2026-02-18', // custom-moved Feb stays Feb 18
        '2026-03-20',
        '2026-04-20',
      ]);
      expect(expanded.upsertTransactions[1].value).toBe(7500);
      expect(expanded.upsertTransactions[3].value).toBe(5000);
    });

    it('does not resurrect a deleted middle occurrence on non-limit all edits', () => {
      const series = makeSeries(fixedRule);
      const withoutFeb = [series[0], series[2]];

      const plan = planRecurringEdit({
        draft: {
          kind: 'recurring',
          startDate: series[0].date,
          value: fixedRule.value,
          frequency: 'monthly',
          limit: fixedRule.limit,
          transaction: {
            description: 'Gym Renamed',
            direction: 'expense',
            typeId: fixedRule.typeId,
            accountId: fixedRule.accountId,
            currency: fixedRule.currency,
            paymentMethodId: fixedRule.paymentMethodId,
          },
        },
        ruleId: fixedRule.id,
        scope: 'all',
        anchorTx: series[0],
        originalRule: fixedRule,
        ruleTransactions: withoutFeb,
        today: parseLocalDate('2026-01-20'),
        generateId: genId,
      });

      expect(plan.upsertTransactions).toHaveLength(2);
      expect(plan.upsertTransactions.map(t => toLocalDateString(t.date))).toEqual(['2026-01-15', '2026-03-15']);
    });

    it('updates coupled direction+typeId and clears paymentMethodId when switching to income', () => {
      const series = makeSeries(fixedRule);
      const plan = planRecurringEdit({
        draft: {
          kind: 'recurring',
          startDate: series[0].date,
          value: fixedRule.value,
          frequency: 'monthly',
          limit: fixedRule.limit,
          transaction: {
            description: fixedRule.description,
            direction: 'income',
            typeId: 'salary',
            accountId: fixedRule.accountId,
            currency: fixedRule.currency,
          },
        },
        ruleId: fixedRule.id,
        scope: 'all',
        anchorTx: series[0],
        originalRule: fixedRule,
        ruleTransactions: series,
        today: parseLocalDate('2026-01-20'),
        generateId: genId,
      });

      expect(plan.upsertRules[0].direction).toBe('income');
      expect(plan.upsertRules[0].paymentMethodId).toBeUndefined();
      expect(plan.upsertTransactions.every(t => t.direction === 'income' && t.typeId === 'salary' && !t.paymentMethodId)).toBe(true);
    });

    it('splits from next scheduled occurrence on this-and-future when anchor is a virtual rule anchor', () => {
      const series = makeSeries(fixedRule); // Jan 15, Feb 15, Mar 15
      const ruleAnchor = {
        ...series[0],
        id: `__rule_${fixedRule.id}__`,
        date: fixedRule.startDate,
      };
      const plan = planRecurringEdit({
        draft: {
          kind: 'recurring',
          startDate: fixedRule.startDate,
          value: 4999,
          frequency: 'monthly',
          limit: fixedRule.limit,
          transaction: {
            description: 'Cloud Plan Pro',
            direction: fixedRule.direction,
            typeId: fixedRule.typeId,
            accountId: fixedRule.accountId,
            currency: fixedRule.currency,
            paymentMethodId: fixedRule.paymentMethodId,
          },
        },
        ruleId: fixedRule.id,
        scope: 'this-and-future',
        anchorTx: ruleAnchor,
        originalRule: fixedRule,
        ruleTransactions: series,
        today: parseLocalDate('2026-02-01'),
        generateId: genId,
        generateRuleId: () => 'rule-split-2',
      });

      expect(plan.upsertRules).toHaveLength(2);
      expect(plan.upsertRules[0]).toMatchObject({
        id: fixedRule.id,
        status: 'canceled',
        canceledAt: parseLocalDate('2026-02-15'),
      });
      expect(plan.upsertRules[1]).toMatchObject({
        id: 'rule-split-2',
        description: 'Cloud Plan Pro',
        value: 4999,
        startDate: parseLocalDate('2026-02-15'),
        limit: { kind: 'count', count: 2 },
        status: 'active',
      });
      expect(plan.upsertTransactions).toHaveLength(2);
      expect(plan.upsertTransactions.map(t => toLocalDateString(t.date))).toEqual(['2026-02-15', '2026-03-15']);
    });

    it('advances changed billing day to split month on this-and-future when anchor is a virtual rule anchor', () => {
      const series = makeSeries(fixedRule); // Jan 15, Feb 15, Mar 15
      const ruleAnchor = {
        ...series[0],
        id: `__rule_${fixedRule.id}__`,
        date: fixedRule.startDate,
      };
      const plan = planRecurringEdit({
        draft: {
          kind: 'recurring',
          startDate: parseLocalDate('2026-01-20'),
          value: fixedRule.value,
          frequency: 'monthly',
          limit: fixedRule.limit,
          transaction: {
            description: fixedRule.description,
            direction: fixedRule.direction,
            typeId: fixedRule.typeId,
            accountId: fixedRule.accountId,
            currency: fixedRule.currency,
            paymentMethodId: fixedRule.paymentMethodId,
          },
        },
        ruleId: fixedRule.id,
        scope: 'this-and-future',
        anchorTx: ruleAnchor,
        originalRule: fixedRule,
        ruleTransactions: series,
        today: parseLocalDate('2026-02-01'),
        generateId: genId,
        generateRuleId: () => 'rule-split-day',
      });

      expect(plan.upsertRules[0]).toMatchObject({
        id: fixedRule.id,
        status: 'canceled',
        canceledAt: parseLocalDate('2026-02-15'),
      });
      expect(plan.upsertRules[1]).toMatchObject({
        id: 'rule-split-day',
        startDate: parseLocalDate('2026-02-20'),
        status: 'active',
      });
      expect(plan.upsertTransactions.map(t => toLocalDateString(t.date))).toEqual(['2026-02-20', '2026-03-20']);
    });

    it('recomputes uncustomized dates when changing frequency and interval via all scope', () => {
      const monthlyRule: RecurringRule = {
        ...baseRule,
        startDate: parseLocalDate('2026-01-10'),
        frequency: 'monthly',
        interval: 1,
        limit: { kind: 'count', count: 4 },
      };
      const series = buildRecurringTransactions(monthlyRule, i => `tx-freq-${i}`);
      const plan = planRecurringEdit({
        draft: {
          kind: 'recurring',
          startDate: parseLocalDate('2026-01-10'),
          value: monthlyRule.value,
          frequency: 'weekly',
          interval: 2,
          limit: { kind: 'count', count: 4 },
          transaction: {
            description: monthlyRule.description,
            direction: monthlyRule.direction,
            typeId: monthlyRule.typeId,
            accountId: monthlyRule.accountId,
            currency: monthlyRule.currency,
            paymentMethodId: monthlyRule.paymentMethodId,
          },
        },
        ruleId: monthlyRule.id,
        scope: 'all',
        anchorTx: series[0],
        originalRule: monthlyRule,
        ruleTransactions: series,
        today: parseLocalDate('2026-01-01'),
        generateId: () => 'new-id',
      });

      expect(plan.upsertRules[0]).toMatchObject({ frequency: 'weekly', interval: 2 });
      expect(plan.upsertTransactions.map(t => toLocalDateString(t.date))).toEqual([
        '2026-01-10',
        '2026-01-24',
        '2026-02-07',
        '2026-02-21',
      ]);
      expect(plan.upsertTransactions[0].recurring).toMatchObject({ frequency: 'weekly', interval: 2 });
    });

    it('keeps until date fixed when splitting via this-and-future', () => {
      const untilDate = parseLocalDate('2026-06-30');
      const untilRule: RecurringRule = {
        ...baseRule,
        startDate: parseLocalDate('2026-01-15'),
        frequency: 'monthly',
        interval: 1,
        limit: { kind: 'until', until: untilDate },
      };
      const series = buildRecurringTransactions(untilRule, i => `tx-until-${i}`);
      expect(series).toHaveLength(6);

      const plan = planRecurringEdit({
        draft: {
          kind: 'recurring',
          startDate: parseLocalDate('2026-04-15'),
          value: 2500,
          frequency: 'monthly',
          interval: 1,
          limit: { kind: 'until', until: untilDate },
          transaction: {
            description: untilRule.description,
            direction: untilRule.direction,
            typeId: untilRule.typeId,
            accountId: untilRule.accountId,
            currency: untilRule.currency,
            paymentMethodId: untilRule.paymentMethodId,
          },
        },
        ruleId: untilRule.id,
        scope: 'this-and-future',
        anchorTx: series[3],
        originalRule: untilRule,
        ruleTransactions: series,
        today: parseLocalDate('2026-04-01'),
        generateId: () => 'new-tx',
        generateRuleId: () => 'rule-until-split',
      });

      expect(plan.upsertRules[1].limit).toEqual({ kind: 'until', until: untilDate });
      expect(plan.upsertTransactions.map(t => toLocalDateString(t.date))).toEqual([
        '2026-04-15',
        '2026-05-15',
        '2026-06-15',
      ]);
      expect(plan.upsertTransactions.every(t => t.value === 2500)).toBe(true);
    });
  });

  describe('multi-frequency & until limits', () => {
    it('advances daily, weekly, monthly, and yearly dates with leap-day clamping', () => {
      expect(toLocalDateString(advanceRecurringDate(parseLocalDate('2026-01-10'), 'daily', 3, 2))).toBe('2026-01-16');
      expect(toLocalDateString(advanceRecurringDate(parseLocalDate('2026-01-10'), 'weekly', 2, 3))).toBe('2026-02-21');
      expect(toLocalDateString(advanceRecurringDate(parseLocalDate('2026-01-31'), 'monthly', 1, 1))).toBe('2026-02-28');
      expect(toLocalDateString(advanceRecurringDate(parseLocalDate('2026-01-31'), 'monthly', 1, 2))).toBe('2026-03-31');
      expect(toLocalDateString(advanceRecurringDate(parseLocalDate('2024-02-29'), 'yearly', 1, 1))).toBe('2025-02-28');
      expect(toLocalDateString(advanceRecurringDate(parseLocalDate('2024-02-29'), 'yearly', 4, 1))).toBe('2028-02-29');
    });

    it('projects ongoing rules over a 24-month calendar horizon capped at MAX_RECURRING_COUNT', () => {
      const daily = buildRecurringTransactions({ ...baseRule, frequency: 'daily', interval: 1 }, i => `d-${i}`);
      expect(daily.length).toBeGreaterThanOrEqual(730);
      expect(daily.length).toBeLessThanOrEqual(MAX_RECURRING_COUNT);

      const biweekly = buildRecurringTransactions({ ...baseRule, frequency: 'weekly', interval: 2 }, i => `bw-${i}`);
      expect(biweekly.length).toBe(53);

      const quarterly = buildRecurringTransactions({ ...baseRule, frequency: 'monthly', interval: 3 }, i => `q-${i}`);
      expect(quarterly).toHaveLength(8);

      const yearly = buildRecurringTransactions({ ...baseRule, frequency: 'yearly', interval: 1 }, i => `y-${i}`);
      expect(yearly).toHaveLength(2);
    });

    it('handles inclusive until end dates across frequencies', () => {
      const exactUntil = buildRecurringTransactions(
        {
          ...baseRule,
          startDate: parseLocalDate('2026-01-01'),
          frequency: 'weekly',
          interval: 2,
          limit: { kind: 'until', until: parseLocalDate('2026-01-29') },
        },
        i => `u-${i}`,
      );
      expect(exactUntil.map(t => toLocalDateString(t.date))).toEqual(['2026-01-01', '2026-01-15', '2026-01-29']);
      expect(exactUntil[0].recurring?.total).toBeUndefined();
      expect(exactUntil[0].recurring?.until).toEqual(parseLocalDate('2026-01-29'));

      const singleDay = buildRecurringTransactions(
        {
          ...baseRule,
          startDate: parseLocalDate('2026-01-01'),
          frequency: 'daily',
          interval: 1,
          limit: { kind: 'until', until: parseLocalDate('2026-01-01') },
        },
        i => `sd-${i}`,
      );
      expect(singleDay).toHaveLength(1);
    });

    it('shifts startDate accurately for daily, weekly, and yearly all-scope edits', () => {
      expect(
        toLocalDateString(
          resolveAllScopeStartDate(
            parseLocalDate('2026-01-01'),
            parseLocalDate('2026-01-15'),
            parseLocalDate('2026-01-17'),
            'weekly',
            2,
          ),
        ),
      ).toBe('2026-01-03');

      expect(
        toLocalDateString(
          resolveAllScopeStartDate(
            parseLocalDate('2026-03-10'),
            parseLocalDate('2027-03-10'),
            parseLocalDate('2027-05-15'),
            'yearly',
          ),
        ),
      ).toBe('2026-05-15');
    });

    it('recomputes the anchor occurrence date on mid-series all-scope cadence changes', () => {
      const monthlyRule: RecurringRule = {
        ...baseRule,
        startDate: parseLocalDate('2026-01-10'),
        frequency: 'monthly',
        interval: 1,
        limit: { kind: 'count', count: 4 },
      };
      const series = buildRecurringTransactions(monthlyRule, i => `tx-mid-${i}`);
      const plan = planRecurringEdit({
        draft: {
          kind: 'recurring',
          startDate: parseLocalDate('2026-03-10'),
          value: monthlyRule.value,
          frequency: 'weekly',
          interval: 2,
          limit: { kind: 'count', count: 4 },
          transaction: {
            description: monthlyRule.description,
            direction: monthlyRule.direction,
            typeId: monthlyRule.typeId,
            accountId: monthlyRule.accountId,
            currency: monthlyRule.currency,
            paymentMethodId: monthlyRule.paymentMethodId,
          },
        },
        ruleId: monthlyRule.id,
        scope: 'all',
        anchorTx: series[2], // Mar 10 (#3)
        originalRule: monthlyRule,
        ruleTransactions: series,
        today: parseLocalDate('2026-01-01'),
        generateId: () => 'new-mid',
      });

      expect(plan.upsertTransactions.map(t => toLocalDateString(t.date))).toEqual([
        '2026-01-10',
        '2026-01-24',
        '2026-02-07',
        '2026-02-21',
      ]);
    });

    it('cancels without spawning an empty active rule when this-and-future until precedes nextStartDate', () => {
      const untilRule: RecurringRule = {
        ...baseRule,
        startDate: parseLocalDate('2026-01-01'),
        frequency: 'monthly',
        interval: 1,
        limit: { kind: 'until', until: parseLocalDate('2026-06-30') },
      };
      const series = buildRecurringTransactions(untilRule, i => `tx-exp-${i}`);
      const ruleAnchor: Transaction = { ...series[0], id: `__rule_${untilRule.id}__` };
      const plan = planRecurringEdit({
        draft: {
          kind: 'recurring',
          startDate: parseLocalDate('2026-01-01'),
          value: untilRule.value,
          frequency: 'monthly',
          interval: 1,
          limit: { kind: 'until', until: parseLocalDate('2026-03-20') },
          transaction: {
            description: untilRule.description,
            direction: untilRule.direction,
            typeId: untilRule.typeId,
            accountId: untilRule.accountId,
            currency: untilRule.currency,
            paymentMethodId: untilRule.paymentMethodId,
          },
        },
        ruleId: untilRule.id,
        scope: 'this-and-future',
        anchorTx: ruleAnchor,
        originalRule: untilRule,
        ruleTransactions: series,
        today: parseLocalDate('2026-03-15'),
        generateId: () => 'unused',
      });

      expect(plan.upsertRules).toHaveLength(1);
      expect(plan.upsertRules[0]).toMatchObject({ id: untilRule.id, status: 'canceled' });
      expect(plan.upsertTransactions).toHaveLength(0);
    });

    it('advances rule-anchor startDate to >= anchorDate when cadence changes on this-and-future', () => {
      const monthlyRule: RecurringRule = {
        ...baseRule,
        startDate: parseLocalDate('2026-01-15'),
        frequency: 'monthly',
        interval: 1,
        limit: { kind: 'infinite' },
      };
      const series = buildRecurringTransactions(monthlyRule, i => `tx-cad-${i}`);
      const ruleAnchor: Transaction = { ...series[0], id: `__rule_${monthlyRule.id}__` };
      const plan = planRecurringEdit({
        draft: {
          kind: 'recurring',
          startDate: parseLocalDate('2026-01-20'),
          value: monthlyRule.value,
          frequency: 'weekly',
          interval: 1,
          limit: { kind: 'infinite' },
          transaction: {
            description: monthlyRule.description,
            direction: monthlyRule.direction,
            typeId: monthlyRule.typeId,
            accountId: monthlyRule.accountId,
            currency: monthlyRule.currency,
            paymentMethodId: monthlyRule.paymentMethodId,
          },
        },
        ruleId: monthlyRule.id,
        scope: 'this-and-future',
        anchorTx: ruleAnchor,
        originalRule: monthlyRule,
        ruleTransactions: series,
        today: parseLocalDate('2026-03-20'),
        generateId: () => 'new-tx',
        generateRuleId: () => 'new-rule',
      });

      const nextRule = plan.upsertRules[1];
      expect(toLocalDateString(nextRule.startDate) >= '2026-04-15').toBe(true);
    });

    it('projects 731 daily occurrences across a leap-year 24-month horizon', () => {
      const leapDaily = buildRecurringTransactions(
        {
          ...baseRule,
          startDate: parseLocalDate('2024-01-01'),
          frequency: 'daily',
          interval: 1,
          limit: { kind: 'infinite' },
        },
        i => `ld-${i}`,
      );
      expect(leapDaily).toHaveLength(731);
    });
  });

  describe('getRecurringRuleLastDate & isRecurringRuleEnded', () => {
    it('returns null and false for infinite rules', () => {
      expect(getRecurringRuleLastDate(baseRule)).toBeNull();
      expect(isRecurringRuleEnded(baseRule, parseLocalDate('2030-01-01'))).toBe(false);
    });

    it('returns false for canceled rules even when their finite schedule is in the past', () => {
      const canceledRule: RecurringRule = {
        ...baseRule,
        status: 'canceled',
        canceledAt: parseLocalDate('2026-02-01'),
        limit: { kind: 'until', until: parseLocalDate('2026-06-30') },
      };
      expect(isRecurringRuleEnded(canceledRule, parseLocalDate('2026-12-23'))).toBe(false);
    });

    it('evaluates until-limited rules against the final generated occurrence date', () => {
      // Monthly on the 15th starting Jan 15, until Jun 30 -> last occurrence is Jun 15
      const untilRule: RecurringRule = {
        ...baseRule,
        startDate: parseLocalDate('2026-01-15'),
        limit: { kind: 'until', until: parseLocalDate('2026-06-30') },
      };
      expect(toLocalDateString(getRecurringRuleLastDate(untilRule)!)).toBe('2026-06-15');

      // Before final occurrence -> active
      expect(isRecurringRuleEnded(untilRule, parseLocalDate('2026-06-14'))).toBe(false);
      // On final occurrence day -> still active
      expect(isRecurringRuleEnded(untilRule, parseLocalDate('2026-06-15'))).toBe(false);
      // Day after final occurrence (even before inclusive until date) -> ended
      expect(isRecurringRuleEnded(untilRule, parseLocalDate('2026-06-16'))).toBe(true);
    });

    it('treats until < startDate as ended relative to the until date', () => {
      const degenerateRule: RecurringRule = {
        ...baseRule,
        startDate: parseLocalDate('2026-06-01'),
        limit: { kind: 'until', until: parseLocalDate('2026-05-01') },
      };
      expect(toLocalDateString(getRecurringRuleLastDate(degenerateRule)!)).toBe('2026-05-01');
      expect(isRecurringRuleEnded(degenerateRule, parseLocalDate('2026-05-02'))).toBe(true);
      expect(isRecurringRuleEnded(degenerateRule, parseLocalDate('2026-05-01'))).toBe(false);
    });

    it('evaluates count-limited rules including custom intervals', () => {
      // 3 occurrences every 2 weeks starting 2026-03-01 -> Mar 1, Mar 15, Mar 29
      const countRule: RecurringRule = {
        ...baseRule,
        startDate: parseLocalDate('2026-03-01'),
        frequency: 'weekly',
        interval: 2,
        limit: { kind: 'count', count: 3 },
      };
      expect(toLocalDateString(getRecurringRuleLastDate(countRule)!)).toBe('2026-03-29');

      expect(isRecurringRuleEnded(countRule, parseLocalDate('2026-03-28'))).toBe(false);
      expect(isRecurringRuleEnded(countRule, parseLocalDate('2026-03-29'))).toBe(false);
      expect(isRecurringRuleEnded(countRule, parseLocalDate('2026-03-30'))).toBe(true);
    });
  });
});

