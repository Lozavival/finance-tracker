import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React from 'react';
import { screen, fireEvent, waitFor, within } from '@testing-library/react';
import { RecurringRulesDialog } from '@/features/transactions/RecurringRulesDialog';
import { InMemoryFinanceRepository } from '@/data/repository';
import { renderWithProviders } from '../../helpers/render-with-providers';
import { parseLocalDate } from '@/data/dates';
import { createTestSettings } from '../../fixtures/test-workspace';

describe('RecurringRulesDialog Component', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('shows Edit button only on active rules and invokes onEditRule when clicked', async () => {
    const initialSettings = createTestSettings();
    const repository = new InMemoryFinanceRepository('development');
    await repository.cancelRecurringRule('rule-rent', parseLocalDate('2026-03-15'));

    const onOpenChange = vi.fn();
    const onAddNew = vi.fn();
    const onEditRule = vi.fn();

    renderWithProviders(
      <RecurringRulesDialog open={true} onOpenChange={onOpenChange} onAddNew={onAddNew} onEditRule={onEditRule} />,
      { initialSettings, repository },
    );

    await waitFor(() => {
      expect(screen.getByText('Salary Deposit')).toBeInTheDocument();
    });

    // Active cards omit redundant status badge and helper text
    expect(screen.queryByText(/^active$/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/generates monthly transactions/i)).not.toBeInTheDocument();

    // Canceled rule is hidden by default inside the collapsible bottom section
    expect(screen.queryByText('Rent')).not.toBeInTheDocument();
    const toggleBtn = screen.getByRole('button', { name: /show inactive/i });
    expect(toggleBtn).toHaveAttribute('aria-expanded', 'false');

    const editButtons = screen.getAllByRole('button', { name: /^edit$/i });
    expect(editButtons).toHaveLength(1);

    fireEvent.click(editButtons[0]);
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(onEditRule).toHaveBeenCalledTimes(1);
    expect(onEditRule).toHaveBeenCalledWith(expect.objectContaining({ id: 'rule-salary', status: 'active' }));

    // Expanding the inactive section reveals the canceled rule with a Canceled badge and without Edit or Stop recurrence
    fireEvent.click(toggleBtn);
    expect(toggleBtn).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('Rent')).toBeInTheDocument();
    expect(screen.getByText(/^canceled$/i)).toBeInTheDocument();
    expect(screen.queryByText(/past transactions preserved/i)).not.toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /^edit$/i })).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: /stop recurrence/i })).toHaveLength(1);
  });

  it('shows compact empty-active message above collapsed inactive section when no active rules exist', async () => {
    const initialSettings = createTestSettings();
    const repository = new InMemoryFinanceRepository('development');
    await repository.cancelRecurringRule('rule-salary', parseLocalDate('2026-03-15'));
    await repository.cancelRecurringRule('rule-rent', parseLocalDate('2026-03-15'));

    renderWithProviders(
      <RecurringRulesDialog open={true} onOpenChange={vi.fn()} onAddNew={vi.fn()} onEditRule={vi.fn()} />,
      { initialSettings, repository },
    );

    await waitFor(() => {
      expect(screen.getByText(/no recurring rules active/i)).toBeInTheDocument();
    });

    expect(screen.getByRole('button', { name: /show inactive/i })).toBeInTheDocument();
    expect(screen.queryByText('Salary Deposit')).not.toBeInTheDocument();
    expect(screen.queryByText('Rent')).not.toBeInTheDocument();
  });

  it('groups ended until and count rules with canceled rules, showing distinct badges and keeping Edit on ended rules', async () => {
    vi.setSystemTime(parseLocalDate('2026-12-23'));

    const initialSettings = createTestSettings();
    const repository = new InMemoryFinanceRepository('production');

    // Active ongoing rule
    await repository.saveTransactionDraft(
      {
        kind: 'recurring',
        startDate: parseLocalDate('2026-01-01'),
        value: 5000,
        frequency: 'monthly',
        interval: 1,
        limit: { kind: 'infinite' },
        transaction: {
          description: 'Active Gym',
          typeId: 'bills',
          direction: 'expense',
          currency: 'USD',
          accountId: 'test-checking',
        },
      },
      null,
    );

    // Ended until-limited rule
    await repository.saveTransactionDraft(
      {
        kind: 'recurring',
        startDate: parseLocalDate('2026-03-01'),
        value: 8000,
        frequency: 'weekly',
        interval: 2,
        limit: { kind: 'until', until: parseLocalDate('2026-06-30') },
        transaction: {
          description: 'Ended Tutoring',
          typeId: 'bills',
          direction: 'expense',
          currency: 'USD',
          accountId: 'test-checking',
        },
      },
      null,
    );

    // Ended count-limited rule (3 monthly occurrences: Jan, Feb, Mar 2026)
    await repository.saveTransactionDraft(
      {
        kind: 'recurring',
        startDate: parseLocalDate('2026-01-10'),
        value: 3000,
        frequency: 'monthly',
        interval: 1,
        limit: { kind: 'count', count: 3 },
        transaction: {
          description: 'Completed Installment Plan',
          typeId: 'bills',
          direction: 'expense',
          currency: 'USD',
          accountId: 'test-checking',
        },
      },
      null,
    );

    // Canceled rule
    const saved = await repository.saveTransactionDraft(
      {
        kind: 'recurring',
        startDate: parseLocalDate('2026-02-01'),
        value: 2000,
        frequency: 'monthly',
        interval: 1,
        limit: { kind: 'infinite' },
        transaction: {
          description: 'Canceled Streaming',
          typeId: 'bills',
          direction: 'expense',
          currency: 'USD',
          accountId: 'test-checking',
        },
      },
      null,
    );
    const canceledRule = saved.recurringRules.find(r => r.description === 'Canceled Streaming')!;
    await repository.cancelRecurringRule(canceledRule.id, parseLocalDate('2026-05-01'));

    const onEditRule = vi.fn();
    renderWithProviders(
      <RecurringRulesDialog open={true} onOpenChange={vi.fn()} onAddNew={vi.fn()} onEditRule={onEditRule} />,
      { initialSettings, repository },
    );

    await waitFor(() => {
      expect(screen.getByText('Active Gym')).toBeInTheDocument();
    });

    // Only the active rule is visible before expanding
    expect(screen.queryByText('Ended Tutoring')).not.toBeInTheDocument();
    expect(screen.queryByText('Completed Installment Plan')).not.toBeInTheDocument();
    expect(screen.queryByText('Canceled Streaming')).not.toBeInTheDocument();
    expect(screen.getByText('Inactive Rules (3)')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /show inactive/i }));

    const activeCard = screen.getByText('Active Gym').closest('.rounded-xl') as HTMLElement;
    const endedUntilCard = screen.getByText('Ended Tutoring').closest('.rounded-xl') as HTMLElement;
    const endedCountCard = screen.getByText('Completed Installment Plan').closest('.rounded-xl') as HTMLElement;
    const canceledCard = screen.getByText('Canceled Streaming').closest('.rounded-xl') as HTMLElement;

    expect(within(endedUntilCard).getByText(/^ended$/i)).toBeInTheDocument();
    expect(within(endedCountCard).getByText(/^ended$/i)).toBeInTheDocument();
    expect(within(canceledCard).getByText(/^canceled$/i)).toBeInTheDocument();

    // Active card keeps Edit + Stop recurrence; ended cards keep Edit only; canceled card has neither
    expect(within(activeCard).getByRole('button', { name: /stop recurrence/i })).toBeInTheDocument();
    expect(within(activeCard).getByRole('button', { name: /^edit$/i })).toBeInTheDocument();

    expect(within(endedUntilCard).queryByRole('button', { name: /stop recurrence/i })).not.toBeInTheDocument();
    expect(within(endedUntilCard).getByRole('button', { name: /^edit$/i })).toBeInTheDocument();

    expect(within(endedCountCard).queryByRole('button', { name: /stop recurrence/i })).not.toBeInTheDocument();
    expect(within(endedCountCard).getByRole('button', { name: /^edit$/i })).toBeInTheDocument();

    expect(within(canceledCard).queryByRole('button', { name: /stop recurrence/i })).not.toBeInTheDocument();
    expect(within(canceledCard).queryByRole('button', { name: /^edit$/i })).not.toBeInTheDocument();

    fireEvent.click(within(endedUntilCard).getByRole('button', { name: /^edit$/i }));
    expect(onEditRule).toHaveBeenCalledTimes(1);
    expect(onEditRule).toHaveBeenCalledWith(expect.objectContaining({ description: 'Ended Tutoring' }));
  });

  it('displays cadence badge, per-unit text, and until date for non-monthly recurring rules', async () => {
    vi.setSystemTime(parseLocalDate('2026-04-01'));

    const initialSettings = createTestSettings();
    const repository = new InMemoryFinanceRepository('production');
    await repository.saveTransactionDraft(
      {
        kind: 'recurring',
        startDate: parseLocalDate('2026-03-01'),
        value: 8000,
        frequency: 'weekly',
        interval: 2,
        limit: { kind: 'until', until: parseLocalDate('2026-06-30') },
        transaction: {
          description: 'Biweekly Tutoring',
          typeId: 'bills',
          direction: 'expense',
          currency: 'USD',
          accountId: 'test-checking',
        },
      },
      null,
    );

    renderWithProviders(
      <RecurringRulesDialog open={true} onOpenChange={vi.fn()} onAddNew={vi.fn()} onEditRule={vi.fn()} />,
      { initialSettings, repository },
    );

    await waitFor(() => {
      expect(screen.getByText('Biweekly Tutoring')).toBeInTheDocument();
    });

    expect(screen.getByText('Every 2 weeks')).toBeInTheDocument();
    expect(screen.getByText('every 2 weeks')).toBeInTheDocument();
    expect(screen.getByText(/until/i)).toBeInTheDocument();
  });
});
