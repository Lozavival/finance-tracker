import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createTestDatabase, type TestDatabaseContext } from '../../helpers/db-test-helper';
import { InMemoryFinanceRepository } from '@/data/repository/inMemoryRepository';
import type { FinanceRepository } from '@/data/repository/types';
import { parseLocalDate, toLocalDateString } from '@/data/dates';
import type { AccountConfig } from '@/data/settings';
import type { TransactionDraft } from '@/data/transactions';

describe('FinanceRepository Contract Parity (InMemory vs SQLite)', () => {
  let dbCtx: TestDatabaseContext;
  let sqliteRepo: FinanceRepository;
  let memoryRepo: FinanceRepository;

  const testAccount: AccountConfig = {
    id: 'contract-card',
    name: 'Contract Card',
    kind: 'Checking',
    currencies: ['USD'],
    openingDate: parseLocalDate('2026-01-01'),
    initials: 'CC',
    color: 'cyan',
    card: {
      name: 'Credit Card',
      closingDay: 15,
      dueDay: 25,
      limit: 500000,
    },
  };

  const testChecking: AccountConfig = {
    id: 'contract-chk',
    name: 'Contract Checking',
    kind: 'Checking',
    currencies: ['USD'],
    openingDate: parseLocalDate('2026-01-01'),
    initials: 'CK',
    color: 'emerald',
  };

  beforeEach(async () => {
    dbCtx = createTestDatabase('production');
    sqliteRepo = dbCtx.repo;
    memoryRepo = new InMemoryFinanceRepository('production');

    // Create accounts in both
    await sqliteRepo.createAccount(testAccount);
    await sqliteRepo.createAccount(testChecking);

    await memoryRepo.createAccount(testAccount);
    await memoryRepo.createAccount(testChecking);
  });

  afterEach(() => {
    dbCtx.cleanup();
  });

  it('both repositories persist single transactions identically', async () => {
    const draft: TransactionDraft = {
      kind: 'single',
      transaction: {
        date: parseLocalDate('2026-03-15'),
        description: 'Parity Lunch',
        typeId: 'food-dining',
        direction: 'expense',
        value: 1850,
        currency: 'USD',
        accountId: 'contract-chk',
      },
    };

    const resSqlite = await sqliteRepo.saveTransactionDraft(draft);
    const resMemory = await memoryRepo.saveTransactionDraft(draft);

    expect(resSqlite.transactions).toHaveLength(1);
    expect(resMemory.transactions).toHaveLength(1);

    const txSqlite = resSqlite.transactions[0];
    const txMemory = resMemory.transactions[0];

    expect(txSqlite.description).toBe(txMemory.description);
    expect(txSqlite.value).toBe(txMemory.value);
    expect(txSqlite.direction).toBe(txMemory.direction);
    expect(txSqlite.currency).toBe(txMemory.currency);
  });

  it('both repositories split installments with identical cent-rounding', async () => {
    const draft: TransactionDraft = {
      kind: 'installments',
      firstDate: parseLocalDate('2026-02-10'),
      totalValue: 10000, // 100.00 split 3 ways -> 33.34, 33.33, 33.33
      count: 3,
      transaction: {
        description: 'New Monitor',
        typeId: 'shopping',
        direction: 'expense',
        currency: 'USD',
        accountId: 'contract-card',
        paymentMethodId: 'credit-card',
      },
    };

    const resSqlite = await sqliteRepo.saveTransactionDraft(draft);
    const resMemory = await memoryRepo.saveTransactionDraft(draft);

    const instSqlite = resSqlite.transactions.sort((a, b) => a.installment!.number - b.installment!.number);
    const instMemory = resMemory.transactions.sort((a, b) => a.installment!.number - b.installment!.number);

    expect(instSqlite).toHaveLength(3);
    expect(instMemory).toHaveLength(3);

    for (let i = 0; i < 3; i++) {
      expect(instSqlite[i].value).toBe(instMemory[i].value);
      expect(instSqlite[i].installment?.number).toBe(instMemory[i].installment?.number);
      expect(instSqlite[i].installment?.total).toBe(instMemory[i].installment?.total);
    }
  });

  it('both repositories delete transactions and update snapshot accordingly', async () => {
    const draft: TransactionDraft = {
      kind: 'single',
      transaction: {
        date: parseLocalDate('2026-03-01'),
        description: 'To Delete',
        typeId: 'food-dining',
        direction: 'expense',
        value: 500,
        currency: 'USD',
        accountId: 'contract-chk',
      },
    };

    const resSqlite = await sqliteRepo.saveTransactionDraft(draft);
    const resMemory = await memoryRepo.saveTransactionDraft(draft);

    const txSqlite = resSqlite.transactions[0];
    const txMemory = resMemory.transactions[0];

    const delSqlite = await sqliteRepo.deleteTransactionTarget(txSqlite, 'only-this');
    const delMemory = await memoryRepo.deleteTransactionTarget(txMemory, 'only-this');

    expect(delSqlite.transactions.some(t => t.id === txSqlite.id)).toBe(false);
    expect(delMemory.transactions.some(t => t.id === txMemory.id)).toBe(false);
  });

  it('both repositories handle recurring edit scopes symmetrically (only-this, this-and-future, all)', async () => {
    const baseDraft: TransactionDraft = {
      kind: 'recurring',
      startDate: parseLocalDate('2026-01-10'),
      value: 2000,
      frequency: 'monthly',
      interval: 1,
      limit: { kind: 'count', count: 4 },
      transaction: {
        description: 'Cloud Plan',
        typeId: 'food-dining',
        direction: 'expense',
        currency: 'USD',
        accountId: 'contract-chk',
      },
    };

    const createdSqlite = await sqliteRepo.saveTransactionDraft(baseDraft);
    const createdMemory = await memoryRepo.saveTransactionDraft(baseDraft);

    const sSeries = createdSqlite.transactions.sort((a, b) => a.date.getTime() - b.date.getTime());
    const mSeries = createdMemory.transactions.sort((a, b) => a.date.getTime() - b.date.getTime());
    expect(sSeries).toHaveLength(4);
    expect(mSeries).toHaveLength(4);

    // 1. only-this on 2nd occurrence updates just that tx while keeping its recurring link
    const editOnlyThis: TransactionDraft = {
      ...baseDraft,
      startDate: sSeries[1].date,
      value: 2500,
      transaction: { ...baseDraft.transaction, description: 'Cloud Plan (Feb Promo)' },
    };
    const resOnlySqlite = await sqliteRepo.saveTransactionDraft(
      editOnlyThis,
      { kind: 'recurring', ruleId: sSeries[1].recurring!.ruleId, series: sSeries, anchorTransaction: sSeries[1] },
      'only-this',
    );
    const resOnlyMemory = await memoryRepo.saveTransactionDraft(
      editOnlyThis,
      { kind: 'recurring', ruleId: mSeries[1].recurring!.ruleId, series: mSeries, anchorTransaction: mSeries[1] },
      'only-this',
    );

    const editedSqlite = resOnlySqlite.transactions.find(t => t.id === sSeries[1].id);
    const editedMemory = resOnlyMemory.transactions.find(t => t.id === mSeries[1].id);
    expect(editedSqlite?.recurring).toEqual(sSeries[1].recurring);
    expect(editedMemory?.recurring).toEqual(mSeries[1].recurring);
    expect(editedSqlite?.value).toBe(2500);
    expect(editedMemory?.value).toBe(2500);

    // 2. this-and-future on 3rd occurrence splits into canceled old rule + new active rule
    const sRemaining = resOnlySqlite.transactions
      .filter(t => t.recurring?.ruleId === sSeries[0].recurring!.ruleId)
      .sort((a, b) => a.date.getTime() - b.date.getTime());
    const mRemaining = resOnlyMemory.transactions
      .filter(t => t.recurring?.ruleId === mSeries[0].recurring!.ruleId)
      .sort((a, b) => a.date.getTime() - b.date.getTime());

    const editFuture: TransactionDraft = {
      ...baseDraft,
      startDate: sRemaining[2].date, // 2026-03-10
      value: 3000,
      transaction: { ...baseDraft.transaction, description: 'Cloud Plan Pro' },
    };
    const resFutureSqlite = await sqliteRepo.saveTransactionDraft(
      editFuture,
      { kind: 'recurring', ruleId: sSeries[0].recurring!.ruleId, series: sRemaining, anchorTransaction: sRemaining[2] },
      'this-and-future',
    );
    const resFutureMemory = await memoryRepo.saveTransactionDraft(
      editFuture,
      { kind: 'recurring', ruleId: mSeries[0].recurring!.ruleId, series: mRemaining, anchorTransaction: mRemaining[2] },
      'this-and-future',
    );

    expect(resFutureSqlite.recurringRules).toHaveLength(2);
    expect(resFutureMemory.recurringRules).toHaveLength(2);
    expect(resFutureSqlite.recurringRules.filter(r => r.status === 'canceled')).toHaveLength(1);
    expect(resFutureMemory.recurringRules.filter(r => r.status === 'canceled')).toHaveLength(1);
    const newSqliteRule = resFutureSqlite.recurringRules.find(r => r.status === 'active')!;
    const newMemoryRule = resFutureMemory.recurringRules.find(r => r.status === 'active')!;
    expect(newSqliteRule.value).toBe(3000);
    expect(newMemoryRule.value).toBe(3000);
    // 2 prior slots (Jan 10 + Feb 10) subtracted from original count 4 => 2 occurrences (Mar 10, Apr 10)
    expect(newSqliteRule.limit).toEqual({ kind: 'count', count: 2 });
    expect(newMemoryRule.limit).toEqual({ kind: 'count', count: 2 });
    // Customized Feb occurrence stays preserved on the canceled old rule with its recurring badge
    const febSqliteAfter = resFutureSqlite.transactions.find(t => t.id === sSeries[1].id);
    const febMemoryAfter = resFutureMemory.transactions.find(t => t.id === mSeries[1].id);
    expect(febSqliteAfter?.value).toBe(2500);
    expect(febMemoryAfter?.value).toBe(2500);
    expect(febSqliteAfter?.recurring?.ruleId).toBe(sSeries[0].recurring!.ruleId);
    expect(febMemoryAfter?.recurring?.ruleId).toBe(mSeries[0].recurring!.ruleId);
  });

  it('preserves custom date/value on only-this edit while propagating uncustomized fields on all (Google Calendar + Policy 2)', async () => {
    const baseDraft: TransactionDraft = {
      kind: 'recurring',
      startDate: parseLocalDate('2026-01-15'),
      value: 5000,
      frequency: 'monthly',
      interval: 1,
      limit: { kind: 'count', count: 3 },
      transaction: {
        description: 'Gym',
        typeId: 'food-dining',
        direction: 'expense',
        currency: 'USD',
        accountId: 'contract-chk',
      },
    };
    const sCreated = await sqliteRepo.saveTransactionDraft(baseDraft);
    const mCreated = await memoryRepo.saveTransactionDraft(baseDraft);
    const sSeries = sCreated.transactions.sort((a, b) => a.date.getTime() - b.date.getTime());
    const mSeries = mCreated.transactions.sort((a, b) => a.date.getTime() - b.date.getTime());
    const sRuleId = sSeries[0].recurring!.ruleId;
    const mRuleId = mSeries[0].recurring!.ruleId;

    // 1. Edit Feb via only-this: move date 15 -> 18 and amount $50 -> $75
    const sOnly = await sqliteRepo.saveTransactionDraft(
      { ...baseDraft, startDate: parseLocalDate('2026-02-18'), value: 7500 },
      { kind: 'recurring', ruleId: sRuleId, series: sSeries, anchorTransaction: sSeries[1] },
      'only-this',
    );
    const mOnly = await memoryRepo.saveTransactionDraft(
      { ...baseDraft, startDate: parseLocalDate('2026-02-18'), value: 7500 },
      { kind: 'recurring', ruleId: mRuleId, series: mSeries, anchorTransaction: mSeries[1] },
      'only-this',
    );

    // 2. Edit Jan via all: rename "Gym" -> "Fitness" and change amount $50 -> $60
    const sSeries2 = sOnly.transactions.sort((a, b) => a.date.getTime() - b.date.getTime());
    const mSeries2 = mOnly.transactions.sort((a, b) => a.date.getTime() - b.date.getTime());
    const sAll = await sqliteRepo.saveTransactionDraft(
      { ...baseDraft, value: 6000, transaction: { ...baseDraft.transaction, description: 'Fitness' } },
      { kind: 'recurring', ruleId: sRuleId, series: sSeries2, anchorTransaction: sSeries2[0] },
      'all',
    );
    const mAll = await memoryRepo.saveTransactionDraft(
      { ...baseDraft, value: 6000, transaction: { ...baseDraft.transaction, description: 'Fitness' } },
      { kind: 'recurring', ruleId: mRuleId, series: mSeries2, anchorTransaction: mSeries2[0] },
      'all',
    );

    for (const res of [sAll, mAll]) {
      const sorted = res.transactions.sort((a, b) => a.date.getTime() - b.date.getTime());
      expect(sorted).toHaveLength(3);
      expect(sorted.map(t => t.description)).toEqual(['Fitness', 'Fitness', 'Fitness']);
      expect(sorted.map(t => toLocalDateString(t.date))).toEqual(['2026-01-15', '2026-02-18', '2026-03-15']);
      // Policy 2: customized Feb value ($75) is protected while Jan & Mar update to $60
      expect(sorted.map(t => t.value)).toEqual([6000, 7500, 6000]);
      expect(sorted.every(t => Boolean(t.recurring))).toBe(true);
    }
  });

  it('keeps 1st occurrence linked on only-this and does not resurrect deleted 1st occurrence on this-and-future or all', async () => {
    const createThree = async (repo: typeof sqliteRepo) => {
      const created = await repo.saveTransactionDraft({
        kind: 'recurring',
        startDate: parseLocalDate('2026-01-15'),
        value: 1000,
        frequency: 'monthly',
      interval: 1,
        limit: { kind: 'count', count: 3 },
        transaction: {
          description: 'Streaming',
          typeId: 'food-dining',
          direction: 'expense',
          currency: 'USD',
          accountId: 'contract-chk',
        },
      });
      return created.transactions.sort((a, b) => a.date.getTime() - b.date.getTime());
    };

    // Variant A: Edit 1st occurrence with only-this (stays linked), then edit 2nd with this-and-future
    const sA = await createThree(sqliteRepo);
    const mA = await createThree(memoryRepo);
    const sRuleA = sA[0].recurring!.ruleId;
    const mRuleA = mA[0].recurring!.ruleId;

    const sOnlyA = await sqliteRepo.saveTransactionDraft(
      {
        kind: 'recurring',
        startDate: sA[0].date,
        value: 1200,
        frequency: 'monthly',
      interval: 1,
        limit: { kind: 'count', count: 3 },
        transaction: {
          description: 'Streaming Jan',
          typeId: 'food-dining',
          direction: 'expense',
          currency: 'USD',
          accountId: 'contract-chk',
        },
      },
      { kind: 'recurring', ruleId: sRuleA, series: sA, anchorTransaction: sA[0] },
      'only-this',
    );
    const mOnlyA = await memoryRepo.saveTransactionDraft(
      {
        kind: 'recurring',
        startDate: mA[0].date,
        value: 1200,
        frequency: 'monthly',
      interval: 1,
        limit: { kind: 'count', count: 3 },
        transaction: {
          description: 'Streaming Jan',
          typeId: 'food-dining',
          direction: 'expense',
          currency: 'USD',
          accountId: 'contract-chk',
        },
      },
      { kind: 'recurring', ruleId: mRuleA, series: mA, anchorTransaction: mA[0] },
      'only-this',
    );

    const sSeriesA = sOnlyA.transactions.sort((a, b) => a.date.getTime() - b.date.getTime());
    const mSeriesA = mOnlyA.transactions.sort((a, b) => a.date.getTime() - b.date.getTime());
    const sSplitA = await sqliteRepo.saveTransactionDraft(
      {
        kind: 'recurring',
        startDate: sSeriesA[1].date,
        value: 1500,
        frequency: 'monthly',
      interval: 1,
        limit: { kind: 'count', count: 3 },
        transaction: {
          description: 'Streaming Updated',
          typeId: 'food-dining',
          direction: 'expense',
          currency: 'USD',
          accountId: 'contract-chk',
        },
      },
      { kind: 'recurring', ruleId: sRuleA, series: sSeriesA, anchorTransaction: sSeriesA[1] },
      'this-and-future',
    );
    const mSplitA = await memoryRepo.saveTransactionDraft(
      {
        kind: 'recurring',
        startDate: mSeriesA[1].date,
        value: 1500,
        frequency: 'monthly',
      interval: 1,
        limit: { kind: 'count', count: 3 },
        transaction: {
          description: 'Streaming Updated',
          typeId: 'food-dining',
          direction: 'expense',
          currency: 'USD',
          accountId: 'contract-chk',
        },
      },
      { kind: 'recurring', ruleId: mRuleA, series: mSeriesA, anchorTransaction: mSeriesA[1] },
      'this-and-future',
    );

    for (const [res, oldRuleId] of [
      [sSplitA, sRuleA],
      [mSplitA, mRuleA],
    ] as const) {
      expect(res.transactions).toHaveLength(3);
      const jan = res.transactions.find(t => toLocalDateString(t.date) === '2026-01-15')!;
      expect(jan.description).toBe('Streaming Jan');
      expect(jan.recurring?.ruleId).toBe(oldRuleId);
      const activeRule = res.recurringRules.find(r => r.status === 'active')!;
      expect(toLocalDateString(activeRule.startDate)).toBe('2026-02-15');
      expect(activeRule.limit).toEqual({ kind: 'count', count: 2 });
      // Cleanup
      await (res === sSplitA ? sqliteRepo : memoryRepo).deleteRecurringRule(oldRuleId);
      await (res === sSplitA ? sqliteRepo : memoryRepo).deleteRecurringRule(activeRule.id);
    }

    // Variant B: Delete 1st occurrence with only-this, then edit 2nd with this-and-future or all
    for (const scope of ['this-and-future', 'all'] as const) {
      const sSeries = await createThree(sqliteRepo);
      const mSeries = await createThree(memoryRepo);
      const sRuleId = sSeries[0].recurring!.ruleId;
      const mRuleId = mSeries[0].recurring!.ruleId;

      const afterDelSqlite = await sqliteRepo.deleteTransactionTarget(sSeries[0], 'only-this');
      const afterDelMemory = await memoryRepo.deleteTransactionTarget(mSeries[0], 'only-this');

      const sRemaining = afterDelSqlite.transactions
        .filter(t => t.recurring?.ruleId === sRuleId)
        .sort((a, b) => a.date.getTime() - b.date.getTime());
      const mRemaining = afterDelMemory.transactions
        .filter(t => t.recurring?.ruleId === mRuleId)
        .sort((a, b) => a.date.getTime() - b.date.getTime());

      const finalSqlite = await sqliteRepo.saveTransactionDraft(
        {
          kind: 'recurring',
          startDate: sRemaining[0].date,
          value: 1500,
          frequency: 'monthly',
      interval: 1,
          limit: { kind: 'count', count: 3 },
          transaction: {
            description: 'Streaming Updated',
            typeId: 'food-dining',
            direction: 'expense',
            currency: 'USD',
            accountId: 'contract-chk',
          },
        },
        { kind: 'recurring', ruleId: sRuleId, series: sRemaining, anchorTransaction: sRemaining[0] },
        scope,
      );
      const finalMemory = await memoryRepo.saveTransactionDraft(
        {
          kind: 'recurring',
          startDate: mRemaining[0].date,
          value: 1500,
          frequency: 'monthly',
      interval: 1,
          limit: { kind: 'count', count: 3 },
          transaction: {
            description: 'Streaming Updated',
            typeId: 'food-dining',
            direction: 'expense',
            currency: 'USD',
            accountId: 'contract-chk',
          },
        },
        { kind: 'recurring', ruleId: mRuleId, series: mRemaining, anchorTransaction: mRemaining[0] },
        scope,
      );

      for (const [label, res, ruleId] of [
        ['sqlite', finalSqlite, sRuleId],
        ['memory', finalMemory, mRuleId],
      ] as const) {
        const ruleTxs = res.transactions
          .filter(t => t.recurring?.ruleId === ruleId)
          .sort((a, b) => a.date.getTime() - b.date.getTime());
        expect(ruleTxs, `${label} (${scope}) remaining series count`).toHaveLength(2);
        expect(toLocalDateString(ruleTxs[0].date)).toBe('2026-02-15');
        expect(toLocalDateString(ruleTxs[1].date)).toBe('2026-03-15');

        const rule = res.recurringRules.find(r => r.id === ruleId)!;
        expect(rule.status).toBe('active');
        expect(toLocalDateString(rule.startDate)).toBe('2026-02-15');
        expect(rule.limit).toEqual({ kind: 'count', count: 2 });

        await (label === 'sqlite' ? sqliteRepo : memoryRepo).deleteRecurringRule(ruleId);
      }
    }
  });
});

