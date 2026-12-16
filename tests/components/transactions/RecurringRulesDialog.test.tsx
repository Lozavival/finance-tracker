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
      expect(screen.getByText('Rent')).toBeInTheDocument();
    });

    const editButtons = screen.getAllByRole('button', { name: /^edit$/i });
    expect(editButtons).toHaveLength(1);

    fireEvent.click(editButtons[0]);
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(onEditRule).toHaveBeenCalledTimes(1);
    expect(onEditRule).toHaveBeenCalledWith(expect.objectContaining({ id: 'rule-salary', status: 'active' }));
  });
});
