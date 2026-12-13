import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import { screen, fireEvent } from '@testing-library/react';
import { AccountFormDialog } from '@/features/accounts/AccountFormDialog';
import { renderWithProviders } from '../../helpers/render-with-providers';
import { TEST_CHECKING_ACCOUNT, TEST_CREDIT_CARD_ACCOUNT } from '../../fixtures/test-accounts';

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

  it('uses noValidate and accepts arbitrary or comma-decimal credit card limits', () => {
    const onSave = vi.fn();

    renderWithProviders(
      <AccountFormDialog
        open={true}
        onOpenChange={vi.fn()}
        account={TEST_CREDIT_CARD_ACCOUNT}
        transactions={[]}
        onSave={onSave}
      />,
    );

    const submitBtn = screen.getByRole('button', { name: /save changes/i });
    const form = submitBtn.closest('form')!;
    expect(form).toHaveAttribute('novalidate');

    const limitInput = document.getElementById('card-limit') as HTMLInputElement;
    expect(limitInput).toHaveAttribute('type', 'text');
    expect(limitInput).toHaveAttribute('inputmode', 'decimal');

    fireEvent.change(limitInput, { target: { value: '2510' } });
    fireEvent.submit(form);

    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave.mock.calls[0][0].card?.limit).toBe(251000);

    onSave.mockClear();
    fireEvent.change(limitInput, { target: { value: '2510,50' } });
    fireEvent.submit(form);

    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave.mock.calls[0][0].card?.limit).toBe(251050);
  });

  it('shows localized inline errors for invalid card limit and billing days without calling onSave', () => {
    const onSave = vi.fn();

    renderWithProviders(
      <AccountFormDialog
        open={true}
        onOpenChange={vi.fn()}
        account={TEST_CREDIT_CARD_ACCOUNT}
        transactions={[]}
        onSave={onSave}
      />,
    );

    const limitInput = document.getElementById('card-limit') as HTMLInputElement;
    const closingInput = document.getElementById('card-closing-day') as HTMLInputElement;
    const dueInput = document.getElementById('card-due-day') as HTMLInputElement;
    const form = screen.getByRole('button', { name: /save changes/i }).closest('form')!;

    fireEvent.change(limitInput, { target: { value: '' } });
    fireEvent.submit(form);

    expect(onSave).not.toHaveBeenCalled();
    expect(limitInput).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByText(/enter a valid card limit/i)).toBeInTheDocument();

    fireEvent.change(limitInput, { target: { value: '-50' } });
    fireEvent.submit(form);

    expect(onSave).not.toHaveBeenCalled();
    expect(limitInput).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByText(/enter a valid card limit/i)).toBeInTheDocument();

    fireEvent.change(limitInput, { target: { value: '2500' } });
    fireEvent.change(closingInput, { target: { value: '10.5' } });
    fireEvent.change(dueInput, { target: { value: '32' } });
    fireEvent.submit(form);

    expect(onSave).not.toHaveBeenCalled();
    expect(closingInput).toHaveAttribute('aria-invalid', 'true');
    expect(dueInput).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getAllByText(/must be between 1 and 31/i)).toHaveLength(2);
  });

  it('shows distinct format and overflow errors for opening balance and card limit', () => {
    const onSave = vi.fn();

    renderWithProviders(
      <AccountFormDialog
        open={true}
        onOpenChange={vi.fn()}
        account={TEST_CREDIT_CARD_ACCOUNT}
        transactions={[]}
        onSave={onSave}
      />,
    );

    const balanceInput = document.getElementById('opening-balance-usd') as HTMLInputElement;
    const limitInput = document.getElementById('card-limit') as HTMLInputElement;
    const form = screen.getByRole('button', { name: /save changes/i }).closest('form')!;

    fireEvent.change(balanceInput, { target: { value: '1.234.567' } });
    fireEvent.change(limitInput, { target: { value: '12,34.56' } });
    fireEvent.submit(form);

    expect(onSave).not.toHaveBeenCalled();
    expect(balanceInput).toHaveAttribute('aria-invalid', 'true');
    expect(limitInput).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getAllByText('Invalid number format.')).toHaveLength(2);

    fireEvent.change(balanceInput, { target: { value: '9999999999999999' } });
    fireEvent.change(limitInput, { target: { value: '9999999999999999' } });
    fireEvent.submit(form);

    expect(onSave).not.toHaveBeenCalled();
    expect(balanceInput).toHaveAttribute('aria-invalid', 'true');
    expect(limitInput).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getAllByText('Value is too large.')).toHaveLength(2);
  });
});
