import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import { screen, fireEvent, waitFor } from '@testing-library/react';
import { toast } from 'sonner';
import { DeleteMethodDialog } from '@/features/settings/DeleteMethodDialog';
import { InMemoryFinanceRepository } from '@/data/repository';
import { type PaymentMethodConfig } from '@/data/settings';
import { renderWithProviders } from '../../helpers/render-with-providers';
import { createTestSettings } from '../../fixtures/test-workspace';
import { TEST_TRANSACTIONS } from '../../fixtures/test-transactions';

describe('DeleteMethodDialog Component', () => {
  const customMethod: PaymentMethodConfig = {
    id: 'paypal',
    name: 'PayPal',
    icon: 'wallet',
    behavior: 'standard',
  };

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('shows "Payment method {name} deleted" without reassignment when method has no transactions', async () => {
    const toastSuccessSpy = vi.spyOn(toast, 'success');
    const repository = new InMemoryFinanceRepository('development');
    await repository.createPaymentMethod(customMethod);

    const settings = createTestSettings();
    settings.paymentMethods = [...settings.paymentMethods, customMethod];

    const onClose = vi.fn();
    const onTransactionsChange = vi.fn();

    renderWithProviders(
      <DeleteMethodDialog
        method={customMethod}
        onClose={onClose}
        transactions={[]}
        onTransactionsChange={onTransactionsChange}
      />,
      { initialSettings: settings, repository },
    );

    const deleteBtn = screen.getByRole('button', { name: /delete method/i });
    expect(deleteBtn).not.toBeDisabled();
    fireEvent.click(deleteBtn);

    expect(onTransactionsChange).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();

    await waitFor(() => {
      expect(toastSuccessSpy).toHaveBeenCalledWith(
        'Payment method "PayPal" deleted',
        expect.objectContaining({ id: 'method-delete-paypal' }),
      );
    });
  });

  it('shows reassignment target in notification when method has transactions', async () => {
    const toastSuccessSpy = vi.spyOn(toast, 'success');
    const repository = new InMemoryFinanceRepository('development');
    await repository.createPaymentMethod(customMethod);

    const settings = createTestSettings();
    settings.paymentMethods = [...settings.paymentMethods, customMethod];
    const targetMethod = settings.paymentMethods[0];

    const matchingTx = {
      ...TEST_TRANSACTIONS[0],
      id: 'tx-paypal-1',
      paymentMethodId: customMethod.id,
    };

    const onClose = vi.fn();
    const onTransactionsChange = vi.fn();

    renderWithProviders(
      <DeleteMethodDialog
        method={customMethod}
        onClose={onClose}
        transactions={[matchingTx]}
        onTransactionsChange={onTransactionsChange}
      />,
      { initialSettings: settings, repository },
    );

    const confirmBtn = screen.getByRole('button', { name: /reassign and delete/i });
    expect(confirmBtn).toBeDisabled();

    fireEvent.click(screen.getByRole('combobox'));
    fireEvent.click(screen.getByRole('option', { name: targetMethod.name }));

    expect(confirmBtn).not.toBeDisabled();
    fireEvent.click(confirmBtn);

    expect(onTransactionsChange).toHaveBeenCalledWith([{ ...matchingTx, paymentMethodId: targetMethod.id }]);
    expect(onClose).toHaveBeenCalled();

    await waitFor(() => {
      expect(toastSuccessSpy).toHaveBeenCalledWith(
        `Payment method "PayPal" deleted and reassigned to "${targetMethod.name}"`,
        expect.objectContaining({ id: 'method-delete-paypal' }),
      );
    });
  });
});
