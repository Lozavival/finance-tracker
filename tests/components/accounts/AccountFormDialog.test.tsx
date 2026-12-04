import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import { screen, fireEvent } from '@testing-library/react';
import { AccountFormDialog } from '@/features/accounts/AccountFormDialog';
import { renderWithProviders } from '../../helpers/render-with-providers';
import { TEST_CHECKING_ACCOUNT } from '../../fixtures/test-accounts';

describe('AccountFormDialog Component', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('closes edit account dialog when clicking the top-right close (X) button', () => {
    const onOpenChange = vi.fn();

    renderWithProviders(
      <AccountFormDialog
        open={true}
        onOpenChange={onOpenChange}
        account={TEST_CHECKING_ACCOUNT}
        transactions={[]}
        onSave={vi.fn()}
      />,
    );

    expect(screen.getByRole('heading', { name: /edit account/i })).toBeInTheDocument();

    const dialogContent = document.querySelector('[data-slot="dialog-content"]');
    const dialogOverlay = document.querySelector('[data-slot="dialog-overlay"]');
    expect(dialogContent).toHaveClass('app-no-drag');
    expect(dialogOverlay).toHaveClass('app-no-drag');

    const closeBtn = screen.getByRole('button', { name: /close/i });
    fireEvent.click(closeBtn);

    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('accepts comma decimal separator for opening balance', () => {
    const onSave = vi.fn();

    renderWithProviders(
      <AccountFormDialog
        open={true}
        onOpenChange={vi.fn()}
        account={TEST_CHECKING_ACCOUNT}
        transactions={[]}
        onSave={onSave}
      />,
    );

    const balanceInput = document.getElementById('opening-balance-usd') as HTMLInputElement;
    expect(balanceInput).toHaveAttribute('type', 'text');
    expect(balanceInput).toHaveAttribute('inputmode', 'decimal');
    fireEvent.change(balanceInput, { target: { value: '500,25' } });

    const submitBtn = screen.getByRole('button', { name: /save changes/i });
    fireEvent.submit(submitBtn.closest('form')!);

    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave.mock.calls[0][0].openingBalances.USD).toBe(50025);
  });
});
