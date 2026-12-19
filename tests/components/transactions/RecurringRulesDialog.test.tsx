import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import { screen, fireEvent, waitFor } from '@testing-library/react';
import { RecurringRulesDialog } from '@/features/transactions/RecurringRulesDialog';
import { InMemoryFinanceRepository } from '@/data/repository';
import { renderWithProviders } from '../../helpers/render-with-providers';
import { parseLocalDate } from '@/data/dates';
import { createTestSettings } from '../../fixtures/test-workspace';

describe('RecurringRulesDialog Component', () => {
  beforeEach(() => {
    vi.clearAllMocks();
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
    const toggleBtn = screen.getByRole('button', { name: /show canceled/i });
    expect(toggleBtn).toHaveAttribute('aria-expanded', 'false');

    const editButtons = screen.getAllByRole('button', { name: /^edit$/i });
    expect(editButtons).toHaveLength(1);

    fireEvent.click(editButtons[0]);
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(onEditRule).toHaveBeenCalledTimes(1);
    expect(onEditRule).toHaveBeenCalledWith(expect.objectContaining({ id: 'rule-salary', status: 'active' }));

    // Expanding the canceled section reveals the canceled rule without redundant badge/helper text (and without Edit)
    fireEvent.click(toggleBtn);
    expect(toggleBtn).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('Rent')).toBeInTheDocument();
    expect(screen.queryByText(/^canceled$/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/past transactions preserved/i)).not.toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /^edit$/i })).toHaveLength(1);
  });

  it('shows compact empty-active message above collapsed canceled section when no active rules exist', async () => {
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

    expect(screen.getByRole('button', { name: /show canceled/i })).toBeInTheDocument();
    expect(screen.queryByText('Salary Deposit')).not.toBeInTheDocument();
    expect(screen.queryByText('Rent')).not.toBeInTheDocument();
  });

  it('displays cadence badge, per-unit text, and until date for non-monthly recurring rules', async () => {
    const initialSettings = createTestSettings();
    const repository = new InMemoryFinanceRepository('empty');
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
