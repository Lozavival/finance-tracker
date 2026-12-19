import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import { renderHook, act, waitFor } from '@testing-library/react';
import { useTransactionActions } from '@/state/useTransactionActions';
import { FinanceProvider, useFinance } from '@/state/FinanceContext';
import { SettingsProvider } from '@/state/SettingsContext';
import { NotificationsProvider } from '@/state/NotificationsContext';
import { I18nProvider } from '@/i18n';
import { InMemoryFinanceRepository, setFinanceRepository } from '@/data/repository';
import { createTestSettings } from '../../fixtures/test-workspace';
import { parseLocalDate } from '@/data/dates';

describe('useTransactionActions Hook', () => {
  let repository: InMemoryFinanceRepository;

  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
    repository = new InMemoryFinanceRepository('development');
    setFinanceRepository(repository);

    vi.spyOn(globalThis, 'fetch').mockImplementation(() =>
      Promise.resolve(
        new Response(JSON.stringify({ result: 'success', rates: { BRL: 5.5 } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    );
  });

  function wrapper({ children }: { children: React.ReactNode }) {
    return (
      <I18nProvider>
        <NotificationsProvider>
          <SettingsProvider initialSettings={createTestSettings()}>
            <FinanceProvider>{children}</FinanceProvider>
          </SettingsProvider>
        </NotificationsProvider>
      </I18nProvider>
    );
  }

  it('manages openAddDialog and openEditDialog lifecycle', async () => {
    const { result } = renderHook(
      () => ({
        actions: useTransactionActions(),
        finance: useFinance(),
      }),
      { wrapper },
    );

    await waitFor(() => {
      expect(result.current.finance.loadStatus).toBe('ready');
    });

    // Open add dialog
    act(() => {
      result.current.actions.openAddDialog();
    });
    expect(result.current.actions.dialogOpen).toBe(true);
    expect(result.current.actions.editingTarget).toBeNull();
    expect(result.current.actions.initialRecurring).toBe(false);

    // Open recurring add dialog
    act(() => {
      result.current.actions.openAddDialog({ recurring: true });
    });
    expect(result.current.actions.dialogOpen).toBe(true);
    expect(result.current.actions.initialRecurring).toBe(true);

    // Open edit dialog on a single transaction
    const targetTx = result.current.finance.transactions[0];
    act(() => {
      result.current.actions.openEditDialog(targetTx);
    });
    expect(result.current.actions.dialogOpen).toBe(true);
    expect(result.current.actions.editingTarget).not.toBeNull();
  });

  it('saves new transaction and closes dialog', async () => {
    const { result } = renderHook(
      () => ({
        actions: useTransactionActions(),
        finance: useFinance(),
      }),
      { wrapper },
    );

    await waitFor(() => {
      expect(result.current.finance.loadStatus).toBe('ready');
    });

    act(() => {
      result.current.actions.openAddDialog();
    });

    await act(async () => {
      result.current.actions.saveTransaction({
        kind: 'single',
        transaction: {
          date: parseLocalDate('2026-03-25'),
          value: 4500,
          currency: 'USD',
          accountId: 'test-checking',
          typeId: 'shopping',
          paymentMethodId: 'debit',
          direction: 'expense',
          description: 'Headphones',
        },
      });
    });

    expect(result.current.actions.dialogOpen).toBe(false);
    expect(result.current.actions.editingTarget).toBeNull();
  });

  it('deletes transaction and provides undo callback', async () => {
    const { result } = renderHook(
      () => ({
        actions: useTransactionActions(),
        finance: useFinance(),
      }),
      { wrapper },
    );

    await waitFor(() => {
      expect(result.current.finance.loadStatus).toBe('ready');
    });

    const targetTx = result.current.finance.transactions[0];
    act(() => {
      result.current.actions.setDeleteTarget(targetTx);
    });
    expect(result.current.actions.deleteTarget).toBe(targetTx);

    act(() => {
      result.current.actions.deleteTransaction('only-this');
    });

    expect(result.current.actions.deleteTarget).toBeNull();
    expect(result.current.finance.transactions.some(tx => tx.id === targetTx.id)).toBe(false);
  });

  it('captures anchorTransaction when opening edit dialog on a recurring occurrence and forwards scope on save', async () => {
    const { result } = renderHook(
      () => ({
        actions: useTransactionActions(),
        finance: useFinance(),
      }),
      { wrapper },
    );

    await waitFor(() => {
      expect(result.current.finance.loadStatus).toBe('ready');
    });

    const recurringTx = result.current.finance.transactions.find(tx => tx.recurring && tx.recurring.iteration >= 2);
    expect(recurringTx).toBeDefined();

    await act(async () => {
      await result.current.actions.openEditDialog(recurringTx!);
    });

    expect(result.current.actions.editingTarget?.kind).toBe('recurring');
    if (result.current.actions.editingTarget?.kind === 'recurring') {
      expect(result.current.actions.editingTarget.anchorTransaction?.id).toBe(recurringTx!.id);
    }

    await act(async () => {
      result.current.actions.saveTransaction(
        {
          kind: 'recurring',
          transaction: {
            description: 'Updated Single Occurrence',
            direction: recurringTx!.direction,
            typeId: recurringTx!.typeId,
            accountId: recurringTx!.accountId,
            currency: recurringTx!.currency,
            ...(recurringTx!.paymentMethodId ? { paymentMethodId: recurringTx!.paymentMethodId } : {}),
          },
          startDate: recurringTx!.date,
          value: 9900,
          frequency: 'monthly',
          interval: 1,
          limit: { kind: 'infinite' },
        },
        'only-this',
      );
    });

    const updated = result.current.finance.transactions.find(tx => tx.id === recurringTx!.id);
    expect(updated?.description).toBe('Updated Single Occurrence');
    expect(updated?.value).toBe(9900);
    expect(updated?.recurring).toEqual(recurringTx!.recurring);
  });

  it('defers persistence for multi-occurrence recurring edits (all & this-and-future) and supports undo', async () => {
    const saveSpy = vi.spyOn(repository, 'saveTransactionDraft');
    const { result } = renderHook(
      () => ({
        actions: useTransactionActions(),
        finance: useFinance(),
      }),
      { wrapper },
    );

    await waitFor(() => {
      expect(result.current.finance.loadStatus).toBe('ready');
    });

    const recurringTx = result.current.finance.transactions.find(tx => tx.recurring && tx.recurring.iteration === 2)!;
    const ruleId = recurringTx.recurring!.ruleId;
    const originalDescription = recurringTx.description;

    await act(async () => {
      await result.current.actions.openEditDialog(recurringTx);
    });

    vi.useFakeTimers();
    try {
      act(() => {
        result.current.actions.saveTransaction(
          {
            kind: 'recurring',
            transaction: {
              description: 'Deferred Series Rename',
              direction: recurringTx.direction,
              typeId: recurringTx.typeId,
              accountId: recurringTx.accountId,
              currency: recurringTx.currency,
              ...(recurringTx.paymentMethodId ? { paymentMethodId: recurringTx.paymentMethodId } : {}),
            },
            startDate: recurringTx.date,
            value: recurringTx.value,
            frequency: 'monthly',
          interval: 1,
            limit: { kind: 'infinite' },
          },
          'all',
        );
      });

      // Optimistic update applied immediately, repository not called yet
      expect(saveSpy).not.toHaveBeenCalled();
      expect(
        result.current.finance.transactions
          .filter(t => t.recurring?.ruleId === ruleId)
          .every(t => t.description === 'Deferred Series Rename'),
      ).toBe(true);

      // Advance past 6000ms UNDO_WINDOW_MS -> commits to repository
      await act(async () => {
        vi.advanceTimersByTime(6100);
      });
      expect(saveSpy).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }

    // Now verify undo via toast / direct saveRecurringSeriesEdit on 'this-and-future'
    const updatedTx = result.current.finance.transactions.find(tx => tx.id === recurringTx.id)!;
    expect(updatedTx.description).toBe('Deferred Series Rename');

    vi.useFakeTimers();
    try {
      let undoFn: (() => void) | undefined;
      act(() => {
        const res = result.current.finance.saveRecurringSeriesEdit(
          {
            kind: 'recurring',
            transaction: {
              description: 'Canceled Future Edit',
              direction: updatedTx.direction,
              typeId: updatedTx.typeId,
              accountId: updatedTx.accountId,
              currency: updatedTx.currency,
              ...(updatedTx.paymentMethodId ? { paymentMethodId: updatedTx.paymentMethodId } : {}),
            },
            startDate: updatedTx.date,
            value: updatedTx.value,
            frequency: 'monthly',
          interval: 1,
            limit: { kind: 'infinite' },
          },
          {
            kind: 'recurring',
            ruleId,
            series: result.current.finance.transactions.filter(t => t.recurring?.ruleId === ruleId),
            anchorTransaction: updatedTx,
          },
          'this-and-future',
        );
        undoFn = res.undo;
      });

      expect(result.current.finance.transactions.some(t => t.description === 'Canceled Future Edit')).toBe(true);

      // Undo before timer expires -> restores state and prevents commit
      act(() => {
        undoFn?.();
        vi.advanceTimersByTime(6100);
      });

      expect(saveSpy).toHaveBeenCalledTimes(1);
      expect(result.current.finance.transactions.some(t => t.description === 'Canceled Future Edit')).toBe(false);
      expect(
        result.current.finance.transactions.find(t => t.id === updatedTx.id)?.description,
      ).toBe('Deferred Series Rename');
      expect(result.current.finance.recurringRules.find(r => r.id === ruleId)?.status).toBe('active');
      expect(originalDescription).not.toBe('Deferred Series Rename');
    } finally {
      vi.useRealTimers();
    }
  });

  it('flushes pending series edit on pagehide with keepalive and rolls back on deferred RPC failure', async () => {
    const saveSpy = vi.spyOn(repository, 'saveTransactionDraft');
    const { result } = renderHook(
      () => ({
        actions: useTransactionActions(),
        finance: useFinance(),
      }),
      { wrapper },
    );

    await waitFor(() => {
      expect(result.current.finance.loadStatus).toBe('ready');
    });

    const recurringTx = result.current.finance.transactions.find(tx => tx.recurring && tx.recurring.iteration === 2)!;
    const ruleId = recurringTx.recurring!.ruleId;
    const originalDescription = recurringTx.description;

    // 1. pagehide flushes pending edit immediately with keepalive: true
    vi.useFakeTimers();
    try {
      act(() => {
        result.current.finance.saveRecurringSeriesEdit(
          {
            kind: 'recurring',
            transaction: {
              description: 'Pagehide Flushed Edit',
              direction: recurringTx.direction,
              typeId: recurringTx.typeId,
              accountId: recurringTx.accountId,
              currency: recurringTx.currency,
              ...(recurringTx.paymentMethodId ? { paymentMethodId: recurringTx.paymentMethodId } : {}),
            },
            startDate: recurringTx.date,
            value: recurringTx.value,
            frequency: 'monthly',
          interval: 1,
            limit: { kind: 'infinite' },
          },
          {
            kind: 'recurring',
            ruleId,
            series: result.current.finance.transactions.filter(t => t.recurring?.ruleId === ruleId),
            anchorTransaction: recurringTx,
          },
          'all',
        );
      });
      expect(saveSpy).not.toHaveBeenCalled();

      await act(async () => {
        window.dispatchEvent(new Event('pagehide'));
      });
      expect(saveSpy).toHaveBeenCalledTimes(1);
      expect(saveSpy.mock.calls[0][3]).toEqual({ keepalive: true });
    } finally {
      vi.useRealTimers();
    }

    // 2. Deferred RPC rejection rolls back optimistic transactions & rule
    const currentTx = result.current.finance.transactions.find(tx => tx.id === recurringTx.id)!;
    const beforeFailDescription = currentTx.description;
    saveSpy.mockRejectedValueOnce(new Error('Simulated network failure'));
    vi.useFakeTimers();
    try {
      act(() => {
        result.current.finance.saveRecurringSeriesEdit(
          {
            kind: 'recurring',
            transaction: {
              description: 'Should Rollback',
              direction: currentTx.direction,
              typeId: currentTx.typeId,
              accountId: currentTx.accountId,
              currency: currentTx.currency,
              ...(currentTx.paymentMethodId ? { paymentMethodId: currentTx.paymentMethodId } : {}),
            },
            startDate: currentTx.date,
            value: currentTx.value,
            frequency: 'monthly',
          interval: 1,
            limit: { kind: 'infinite' },
          },
          {
            kind: 'recurring',
            ruleId,
            series: result.current.finance.transactions.filter(t => t.recurring?.ruleId === ruleId),
            anchorTransaction: currentTx,
          },
          'this-and-future',
        );
      });

      expect(result.current.finance.transactions.some(t => t.description === 'Should Rollback')).toBe(true);

      await act(async () => {
        vi.advanceTimersByTime(6100);
        await Promise.resolve();
      });

      expect(result.current.finance.transactions.some(t => t.description === 'Should Rollback')).toBe(false);
      expect(
        result.current.finance.transactions.find(t => t.id === currentTx.id)?.description,
      ).toBe(beforeFailDescription);
      expect(result.current.finance.recurringRules.find(r => r.id === ruleId)?.status).toBe('active');
      expect(originalDescription).toBe('Rent');
    } finally {
      vi.useRealTimers();
    }
  });

  it('openEditRecurringRule loads full history, builds rule anchor, and opens dialog with isRuleEdit', async () => {
    const { result } = renderHook(
      () => ({ actions: useTransactionActions(), finance: useFinance() }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.finance.loadStatus).toBe('ready'));

    const activeRule = result.current.finance.recurringRules.find(r => r.status === 'active')!;
    expect(activeRule).toBeDefined();

    await act(async () => {
      await result.current.actions.openEditRecurringRule(activeRule);
    });

    expect(result.current.finance.loadedFromDate).toBeNull();
    expect(result.current.actions.dialogOpen).toBe(true);
    expect(result.current.actions.editingTarget).toMatchObject({
      kind: 'recurring',
      ruleId: activeRule.id,
      isRuleEdit: true,
      anchorTransaction: {
        id: `__rule_${activeRule.id}__`,
        description: activeRule.description,
        value: activeRule.value,
      },
    });
  });
});
