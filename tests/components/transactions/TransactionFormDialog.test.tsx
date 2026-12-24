import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React from 'react';
import { screen, fireEvent, waitFor } from '@testing-library/react';
import { TransactionFormDialog } from '@/components/shared/transaction-dialogs/TransactionFormDialog';
import { renderWithProviders } from '../../helpers/render-with-providers';
import { parseLocalDate } from '@/data/dates';
import { createTestSettings } from '../../fixtures/test-workspace';

describe('TransactionFormDialog Component', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  const defaultDate = parseLocalDate('2026-03-15');
  const initialSettings = createTestSettings();

  it('renders modal in add mode with default fields', () => {
    renderWithProviders(
      <TransactionFormDialog
        open={true}
        editing={null}
        defaultDate={defaultDate}
        defaultAccount="test-checking"
        onOpenChange={vi.fn()}
        onSave={vi.fn()}
      />,
      { initialSettings },
    );

    expect(screen.getByRole('heading', { name: /add transaction/i })).toBeInTheDocument();
    expect(screen.getByLabelText(/description/i)).toBeInTheDocument();
  });

  it('validates required fields before submitting', () => {
    const onSave = vi.fn();

    renderWithProviders(
      <TransactionFormDialog
        open={true}
        editing={null}
        defaultDate={defaultDate}
        onOpenChange={vi.fn()}
        onSave={onSave}
      />,
      { initialSettings },
    );

    // Try submitting without description or amount
    const submitBtn = screen.getByRole('button', { name: /^add transaction$/i });
    const form = submitBtn.closest('form')!;
    fireEvent.submit(form);

    expect(onSave).not.toHaveBeenCalled();
  });

  it('fills fields and submits single transaction draft', async () => {
    const onSave = vi.fn();

    renderWithProviders(
      <TransactionFormDialog
        open={true}
        editing={null}
        defaultDate={defaultDate}
        defaultAccount="test-checking"
        onOpenChange={vi.fn()}
        onSave={onSave}
      />,
      { initialSettings },
    );

    const descInput = await screen.findByLabelText(/description/i);
    fireEvent.change(descInput, { target: { value: 'Coffee and Pastry' } });

    const valueInput = await waitFor(() => {
      const el = document.getElementById('transaction-value') as HTMLInputElement | null;
      if (!el) throw new Error('value input not ready');
      return el;
    });
    fireEvent.change(valueInput, { target: { value: '12.50' } });

    const submitBtn = screen.getByRole('button', { name: /^add transaction$/i });
    const form = submitBtn.closest('form')!;
    expect(form).toBeInTheDocument();
    fireEvent.submit(form);

    expect(onSave).toHaveBeenCalledTimes(1);
    const draft = onSave.mock.calls[0][0];
    expect(draft.kind).toBe('single');
    expect(draft.transaction.description).toBe('Coffee and Pastry');
    expect(draft.transaction.value).toBe(1250);
  });

  it('accepts comma as decimal separator when submitting transaction value', async () => {
    const onSave = vi.fn();

    renderWithProviders(
      <TransactionFormDialog
        open={true}
        editing={null}
        defaultDate={defaultDate}
        defaultAccount="test-checking"
        onOpenChange={vi.fn()}
        onSave={onSave}
      />,
      { initialSettings },
    );

    const descInput = await screen.findByLabelText(/description/i);
    fireEvent.change(descInput, { target: { value: 'Padaria' } });

    const valueInput = document.getElementById('transaction-value') as HTMLInputElement;
    expect(valueInput).toHaveAttribute('type', 'text');
    expect(valueInput).toHaveAttribute('inputmode', 'decimal');
    fireEvent.change(valueInput, { target: { value: '31,50' } });

    const submitBtn = screen.getByRole('button', { name: /^add transaction$/i });
    fireEvent.submit(submitBtn.closest('form')!);

    expect(onSave).toHaveBeenCalledTimes(1);
    const draft = onSave.mock.calls[0][0];
    expect(draft.kind).toBe('single');
    expect(draft.transaction.value).toBe(3150);
  });

  it('blocks submitting when transaction date is before account opening date', () => {
    const onSave = vi.fn();
    const earlierDate = parseLocalDate('2025-12-25'); // TEST_CHECKING_ACCOUNT opens 2026-01-01

    renderWithProviders(
      <TransactionFormDialog
        open={true}
        editing={null}
        defaultDate={earlierDate}
        defaultAccount="test-checking"
        onOpenChange={vi.fn()}
        onSave={onSave}
      />,
      { initialSettings },
    );

    const descInput = screen.getByLabelText(/description/i);
    fireEvent.change(descInput, { target: { value: 'Before opening' } });

    const valueInput = document.getElementById('transaction-value') as HTMLInputElement;
    fireEvent.change(valueInput, { target: { value: '31' } });

    const submitBtn = screen.getByRole('button', { name: /^add transaction$/i });
    fireEvent.submit(submitBtn.closest('form')!);

    expect(onSave).not.toHaveBeenCalled();
    const matches = screen.getAllByText(/cannot be earlier than .* opening date.*2026/i);
    expect(matches).toHaveLength(1);
  });

  it('blocks transfer submission when date is before origin or destination account opening date', () => {
    const onSave = vi.fn();
    const earlierDate = parseLocalDate('2025-12-25'); // TEST_CHECKING_ACCOUNT & TEST_SAVINGS_ACCOUNT open 2026-01-01

    renderWithProviders(
      <TransactionFormDialog
        open={true}
        editing={null}
        defaultDate={earlierDate}
        defaultAccount="test-checking"
        onOpenChange={vi.fn()}
        onSave={onSave}
      />,
      { initialSettings },
    );

    fireEvent.click(screen.getByRole('radio', { name: /transfer/i }));

    const valueInput = document.getElementById('transaction-value') as HTMLInputElement;
    fireEvent.change(valueInput, { target: { value: '50,00' } });

    const submitBtn = screen.getByRole('button', { name: /^add transaction$/i });
    fireEvent.submit(submitBtn.closest('form')!);

    expect(onSave).not.toHaveBeenCalled();
    const matches = screen.getAllByText(/cannot be earlier than .* opening date.*2026/i);
    expect(matches).toHaveLength(1);
  });

  it('prevents selecting or typing a date before account opening date via DateField minDate and blocks submit', async () => {
    const onSave = vi.fn();
    renderWithProviders(
      <TransactionFormDialog
        open={true}
        editing={null}
        defaultDate={defaultDate}
        defaultAccount="test-checking"
        onOpenChange={vi.fn()}
        onSave={onSave}
      />,
      { initialSettings },
    );

    const descInput = screen.getByLabelText(/description/i);
    fireEvent.change(descInput, { target: { value: 'Invalid date test' } });

    const valueInput = document.getElementById('transaction-value') as HTMLInputElement;
    fireEvent.change(valueInput, { target: { value: '45.00' } });

    const dateInput = screen.getByRole('textbox', { name: /choose date/i }) as HTMLInputElement;
    fireEvent.focus(dateInput);
    fireEvent.change(dateInput, { target: { value: '12/25/2025' } }); // TEST_CHECKING_ACCOUNT opens 2026-01-01

    expect(screen.getByRole('alert')).toHaveTextContent(/outside the allowed range/i);
    expect(dateInput).toHaveAttribute('aria-invalid', 'true');

    const submitBtn = screen.getByRole('button', { name: /^add transaction$/i });
    fireEvent.submit(submitBtn.closest('form')!);
    expect(onSave).not.toHaveBeenCalled();

    // Incomplete input submitted directly via Enter must also block save and surface inline error
    fireEvent.change(dateInput, { target: { value: '03/' } });
    fireEvent.submit(submitBtn.closest('form')!);
    expect(onSave).not.toHaveBeenCalled();
    expect(screen.getAllByText(/MM\/DD\/YYYY/)).toHaveLength(1);

    // Blurring after incomplete submit hands off to DateField's role="alert" without duplicating the error
    fireEvent.blur(dateInput);
    expect(screen.getAllByText(/MM\/DD\/YYYY/)).toHaveLength(1);
    expect(screen.getByRole('alert')).toHaveTextContent(/MM\/DD\/YYYY/);
  });

  it('shows non-blocking info alert when a future date is selected and still allows submission', () => {
    const onSave = vi.fn();
    const futureDate = new Date();
    futureDate.setDate(futureDate.getDate() + 10);

    renderWithProviders(
      <TransactionFormDialog
        open={true}
        editing={null}
        defaultDate={futureDate}
        defaultAccount="test-checking"
        onOpenChange={vi.fn()}
        onSave={onSave}
      />,
      { initialSettings },
    );

    expect(screen.getByText(/is in the future/i)).toBeInTheDocument();

    const descInput = screen.getByLabelText(/description/i);
    fireEvent.change(descInput, { target: { value: 'Scheduled Transfer' } });

    const valueInput = document.getElementById('transaction-value') as HTMLInputElement;
    fireEvent.change(valueInput, { target: { value: '250.00' } });

    const submitBtn = screen.getByRole('button', { name: /^add transaction$/i });
    fireEvent.submit(submitBtn.closest('form')!);

    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave.mock.calls[0][0].transaction.description).toBe('Scheduled Transfer');
  });

  it('allows submitting a new single expense with None as payment method', () => {
    const onSave = vi.fn();

    renderWithProviders(
      <TransactionFormDialog
        open={true}
        editing={null}
        defaultDate={defaultDate}
        defaultAccount="test-checking"
        onOpenChange={vi.fn()}
        onSave={onSave}
      />,
      { initialSettings },
    );

    fireEvent.change(screen.getByLabelText(/description/i), { target: { value: 'ETF Purchase' } });
    fireEvent.change(document.getElementById('transaction-value') as HTMLInputElement, { target: { value: '500.00' } });

    const paymentSelect = screen.getByRole('combobox', { name: /form of payment/i });
    fireEvent.click(paymentSelect);
    fireEvent.click(screen.getByRole('option', { name: /^none$/i }));

    expect(screen.queryByLabelText(/installments/i)).not.toBeInTheDocument();

    const submitBtn = screen.getByRole('button', { name: /^add transaction$/i });
    fireEvent.submit(submitBtn.closest('form')!);

    expect(onSave).toHaveBeenCalledTimes(1);
    const draft = onSave.mock.calls[0][0];
    expect(draft.kind).toBe('single');
    expect(draft.transaction.paymentMethodId).toBeUndefined();
    expect('paymentMethodId' in draft.transaction).toBe(false);
  });

  it('allows submitting a new recurring expense with None as payment method', () => {
    const onSave = vi.fn();

    renderWithProviders(
      <TransactionFormDialog
        open={true}
        editing={null}
        defaultDate={defaultDate}
        defaultAccount="test-checking"
        initialRecurring={true}
        onOpenChange={vi.fn()}
        onSave={onSave}
      />,
      { initialSettings },
    );

    fireEvent.change(screen.getByLabelText(/description/i), { target: { value: 'Monthly Investment' } });
    fireEvent.change(document.getElementById('transaction-value') as HTMLInputElement, { target: { value: '300.00' } });

    const paymentSelect = screen.getByRole('combobox', { name: /form of payment/i });
    fireEvent.click(paymentSelect);
    fireEvent.click(screen.getByRole('option', { name: /^none$/i }));

    const submitBtn = screen.getByRole('button', { name: /^add transaction$/i });
    fireEvent.submit(submitBtn.closest('form')!);

    expect(onSave).toHaveBeenCalledTimes(1);
    const draft = onSave.mock.calls[0][0];
    expect(draft.kind).toBe('recurring');
    expect(draft.transaction.paymentMethodId).toBeUndefined();
    expect('paymentMethodId' in draft.transaction).toBe(false);
  });

  it('preserves None when editing an expense that has no payment method', () => {
    const onSave = vi.fn();

    renderWithProviders(
      <TransactionFormDialog
        open={true}
        editing={{
          kind: 'single',
          transaction: {
            id: 'tx-no-method',
            date: defaultDate,
            direction: 'expense',
            value: 15000,
            currency: 'USD',
            description: 'Brokerage Deposit',
            accountId: 'test-checking',
            typeId: 'shopping',
          },
        }}
        defaultDate={defaultDate}
        onOpenChange={vi.fn()}
        onSave={onSave}
      />,
      { initialSettings },
    );

    expect(screen.getByRole('combobox', { name: /form of payment/i })).toHaveValue('None');

    const submitBtn = screen.getByRole('button', { name: /save changes/i });
    fireEvent.submit(submitBtn.closest('form')!);

    expect(onSave).toHaveBeenCalledTimes(1);
    const draft = onSave.mock.calls[0][0];
    expect(draft.kind).toBe('single');
    expect(draft.transaction.paymentMethodId).toBeUndefined();
    expect('paymentMethodId' in draft.transaction).toBe(false);
  });

  it('allows switching an existing expense payment method to None', () => {
    const onSave = vi.fn();

    renderWithProviders(
      <TransactionFormDialog
        open={true}
        editing={{
          kind: 'single',
          transaction: {
            id: 'tx-with-method',
            date: defaultDate,
            direction: 'expense',
            value: 2500,
            currency: 'USD',
            description: 'Account Fee',
            accountId: 'test-checking',
            paymentMethodId: 'debit-card',
            typeId: 'bills',
          },
        }}
        defaultDate={defaultDate}
        onOpenChange={vi.fn()}
        onSave={onSave}
      />,
      { initialSettings },
    );

    const paymentSelect = screen.getByRole('combobox', { name: /form of payment/i });
    fireEvent.click(paymentSelect);
    fireEvent.click(screen.getByRole('option', { name: /^none$/i }));

    const submitBtn = screen.getByRole('button', { name: /save changes/i });
    fireEvent.submit(submitBtn.closest('form')!);

    expect(onSave).toHaveBeenCalledTimes(1);
    const draft = onSave.mock.calls[0][0];
    expect(draft.kind).toBe('single');
    expect(draft.transaction.paymentMethodId).toBeUndefined();
    expect('paymentMethodId' in draft.transaction).toBe(false);
  });

  it('uses noValidate and validates invalid installment counts without crashing', () => {
    const onSave = vi.fn();

    renderWithProviders(
      <TransactionFormDialog
        open={true}
        editing={null}
        defaultDate={defaultDate}
        defaultAccount="test-credit-card"
        onOpenChange={vi.fn()}
        onSave={onSave}
      />,
      { initialSettings },
    );

    const submitBtn = screen.getByRole('button', { name: /^add transaction$/i });
    const form = submitBtn.closest('form')!;
    expect(form).toHaveAttribute('novalidate');

    fireEvent.change(screen.getByLabelText(/description/i), { target: { value: 'Laptop' } });
    fireEvent.change(document.getElementById('transaction-value') as HTMLInputElement, {
      target: { value: '1200.00' },
    });

    const installmentsInput = document.getElementById('transaction-installments') as HTMLInputElement;
    expect(installmentsInput).toBeInTheDocument();

    for (const invalidValue of ['0', '-1', '', '2.5', '49']) {
      fireEvent.change(installmentsInput, { target: { value: invalidValue } });
      expect(screen.queryByText(/×/)).not.toBeInTheDocument();

      fireEvent.submit(form);
      expect(onSave).not.toHaveBeenCalled();
      expect(installmentsInput).toHaveAttribute('aria-invalid', 'true');
      expect(screen.getByText(/whole number of installments between 1 and 48/i)).toBeInTheDocument();
    }

    fireEvent.change(installmentsInput, { target: { value: '3' } });
    expect(screen.queryByText(/whole number of installments between 1 and 48/i)).not.toBeInTheDocument();
    expect(screen.getByText(/3 × \$400\.00/)).toBeInTheDocument();

    fireEvent.submit(form);
    expect(onSave).toHaveBeenCalledTimes(1);
    const draft = onSave.mock.calls[0][0];
    expect(draft.kind).toBe('installments');
    expect(draft.count).toBe(3);
  });

  it('validates fixed-count recurring occurrences (1-732) and huge overflow values without crashing', () => {
    const onSave = vi.fn();

    renderWithProviders(
      <TransactionFormDialog
        open={true}
        editing={null}
        defaultDate={defaultDate}
        defaultAccount="test-checking"
        onOpenChange={vi.fn()}
        onSave={onSave}
      />,
      { initialSettings },
    );

    const form = screen.getByRole('button', { name: /^add transaction$/i }).closest('form')!;
    fireEvent.change(screen.getByLabelText(/description/i), { target: { value: 'Gym' } });

    const valueInput = document.getElementById('transaction-value') as HTMLInputElement;
    fireEvent.change(valueInput, { target: { value: `1${'0'.repeat(308)}` } });
    fireEvent.submit(form);
    expect(onSave).not.toHaveBeenCalled();
    expect(valueInput).toHaveAttribute('aria-invalid', 'true');

    fireEvent.change(valueInput, { target: { value: '50.00' } });
    fireEvent.click(screen.getByRole('switch', { name: /^repeat$/i }));
    fireEvent.click(screen.getByRole('button', { name: /after n/i }));

    const recurringInput = document.getElementById('recurring-count') as HTMLInputElement;
    for (const invalidCount of ['0', '-1', '', '733', '10000000']) {
      fireEvent.change(recurringInput, { target: { value: invalidCount } });
      fireEvent.submit(form);
      expect(onSave).not.toHaveBeenCalled();
      expect(recurringInput).toHaveAttribute('aria-invalid', 'true');
      expect(screen.getByText(/whole number of occurrences between 1 and 732/i)).toBeInTheDocument();
    }

    fireEvent.change(recurringInput, { target: { value: '12' } });
    fireEvent.submit(form);
    expect(onSave).toHaveBeenCalledTimes(1);
    const draft = onSave.mock.calls[0][0];
    expect(draft.kind).toBe('recurring');
    expect(draft.frequency).toBe('monthly');
    expect(draft.interval).toBe(1);
    expect(draft.limit).toEqual({ kind: 'count', count: 12 });
  });

  it('supports selecting non-monthly frequency, custom interval, and On date (until) limit with validation', () => {
    const onSave = vi.fn();

    renderWithProviders(
      <TransactionFormDialog
        open={true}
        editing={null}
        defaultDate={defaultDate}
        defaultAccount="test-checking"
        initialRecurring={true}
        onOpenChange={vi.fn()}
        onSave={onSave}
      />,
      { initialSettings },
    );

    const form = screen.getByRole('button', { name: /^add transaction$/i }).closest('form')!;
    fireEvent.change(screen.getByLabelText(/description/i), { target: { value: 'Biweekly Tutoring' } });
    fireEvent.change(document.getElementById('transaction-value') as HTMLInputElement, { target: { value: '80.00' } });

    // Set interval to 2 and frequency to weekly
    const intervalInput = document.getElementById('recurring-interval') as HTMLInputElement;
    fireEvent.change(intervalInput, { target: { value: '0' } });
    fireEvent.submit(form);
    expect(onSave).not.toHaveBeenCalled();
    expect(screen.getByText(/whole number between 1 and 99/i)).toBeInTheDocument();

    fireEvent.change(intervalInput, { target: { value: '2' } });
    fireEvent.click(document.getElementById('recurring-frequency') as HTMLElement);
    fireEvent.click(screen.getByRole('option', { name: /weeks/i }));

    // Choose "On date" without picking a date -> validation error
    fireEvent.click(screen.getByRole('button', { name: /on date/i }));
    fireEvent.submit(form);
    expect(onSave).not.toHaveBeenCalled();
    expect(screen.getByText(/choose an end date/i)).toBeInTheDocument();

    // Pick valid end date after defaultDate (2026-03-15)
    const untilInput = document.getElementById('recurring-until') as HTMLInputElement;
    fireEvent.focus(untilInput);
    fireEvent.change(untilInput, { target: { value: '06/30/2026' } });
    fireEvent.blur(untilInput);

    fireEvent.submit(form);
    expect(onSave).toHaveBeenCalledTimes(1);
    const draft = onSave.mock.calls[0][0];
    expect(draft.kind).toBe('recurring');
    expect(draft.frequency).toBe('weekly');
    expect(draft.interval).toBe(2);
    expect(draft.limit.kind).toBe('until');

    // Submitting while end date is cleared (before blur restores previous value) must block save
    fireEvent.focus(untilInput);
    fireEvent.change(untilInput, { target: { value: '' } });
    fireEvent.submit(form);
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/choose an end date/i)).toBeInTheDocument();
  });

  it('resets recurrence frequency, interval, and until state when switching to a single transaction', () => {
    const onSave = vi.fn();
    const recurringAnchor = {
      id: 'tx-rec-weekly',
      date: parseLocalDate('2026-03-01'),
      description: 'Weekly Gym',
      typeId: 'bills',
      direction: 'expense' as const,
      value: 2000,
      currency: 'USD' as const,
      accountId: 'test-checking',
      recurring: {
        ruleId: 'rule-gym',
        iteration: 1,
        frequency: 'weekly' as const,
        interval: 2,
        until: parseLocalDate('2026-06-30'),
      },
    };
    const singleTx = {
      id: 'tx-single',
      date: parseLocalDate('2026-03-10'),
      description: 'Groceries',
      typeId: 'bills',
      direction: 'expense' as const,
      value: 5000,
      currency: 'USD' as const,
      accountId: 'test-checking',
    };

    const { rerender } = renderWithProviders(
      <TransactionFormDialog
        open={true}
        editing={{ kind: 'recurring', ruleId: 'rule-gym', series: [recurringAnchor], anchorTransaction: recurringAnchor }}
        defaultDate={defaultDate}
        onOpenChange={vi.fn()}
        onSave={onSave}
      />,
      { initialSettings },
    );

    rerender(
      <TransactionFormDialog
        open={true}
        editing={{ kind: 'single', transaction: singleTx }}
        defaultDate={defaultDate}
        onOpenChange={vi.fn()}
        onSave={onSave}
      />,
    );

    fireEvent.click(screen.getByRole('switch', { name: /^repeat$/i }));
    expect(document.getElementById('recurring-interval')).toHaveValue(1);
    expect(document.getElementById('recurring-until')).not.toBeInTheDocument();
  });

  it('does not crash when opened with an empty editing.series array', () => {
    expect(() =>
      renderWithProviders(
        <TransactionFormDialog
          open={true}
          editing={{ kind: 'installments', series: [] }}
          defaultDate={defaultDate}
          onOpenChange={vi.fn()}
          onSave={vi.fn()}
        />,
        { initialSettings },
      ),
    ).not.toThrow();
  });

  it('shows distinct errors for empty/non-positive, invalid format, and oversized amounts', () => {
    const onSave = vi.fn();

    renderWithProviders(
      <TransactionFormDialog
        open={true}
        editing={null}
        defaultDate={defaultDate}
        defaultAccount="test-checking"
        onOpenChange={vi.fn()}
        onSave={onSave}
      />,
      { initialSettings },
    );

    const submitBtn = screen.getByRole('button', { name: /^add transaction$/i });
    const form = submitBtn.closest('form')!;
    const amountInput = document.getElementById('transaction-value') as HTMLInputElement;

    fireEvent.change(amountInput, { target: { value: '' } });
    fireEvent.submit(form);
    expect(screen.getByText('Enter a value greater than zero.')).toBeInTheDocument();

    fireEvent.change(amountInput, { target: { value: '0' } });
    fireEvent.submit(form);
    expect(screen.getByText('Enter a value greater than zero.')).toBeInTheDocument();

    for (const badFormat of ['1.234.567', '12,34.56', 'abc']) {
      fireEvent.change(amountInput, { target: { value: badFormat } });
      fireEvent.submit(form);
      expect(screen.getByText('Invalid number format.')).toBeInTheDocument();
    }

    fireEvent.change(amountInput, { target: { value: '9999999999999999' } });
    fireEvent.submit(form);
    expect(screen.getByText('Value is too large.')).toBeInTheDocument();
    expect(onSave).not.toHaveBeenCalled();
  });

  it('initializes from anchorTransaction and prompts for edit scope (only-this, this-and-future, all) on save', () => {
    const onSave = vi.fn();
    const series = [
      {
        id: 'tx-rec-1',
        date: parseLocalDate('2026-01-15'),
        description: 'Cloud Storage',
        typeId: 'bills',
        direction: 'expense' as const,
        value: 999,
        currency: 'USD' as const,
        accountId: 'test-checking',
        paymentMethodId: 'debit',
        recurring: { ruleId: 'rule-cloud', iteration: 1, total: 6, frequency: 'monthly' as const },
      },
      {
        id: 'tx-rec-2',
        date: parseLocalDate('2026-02-15'),
        description: 'Cloud Storage',
        typeId: 'bills',
        direction: 'expense' as const,
        value: 999,
        currency: 'USD' as const,
        accountId: 'test-checking',
        paymentMethodId: 'debit',
        recurring: { ruleId: 'rule-cloud', iteration: 2, total: 6, frequency: 'monthly' as const },
      },
    ];

    renderWithProviders(
      <TransactionFormDialog
        open={true}
        editing={{ kind: 'recurring', ruleId: 'rule-cloud', series, anchorTransaction: series[1] }}
        defaultDate={defaultDate}
        onOpenChange={vi.fn()}
        onSave={onSave}
      />,
      { initialSettings },
    );

    // Date input reflects anchorTransaction (Feb 15, 2026), not series[0] (Jan 15)
    const dateInput = document.getElementById('transaction-date') as HTMLInputElement;
    expect(dateInput.value).toMatch(/02\/15\/2026|15\/02\/2026/);

    // Submit form -> opens scope confirmation dialog instead of saving immediately
    const saveBtn = screen.getByRole('button', { name: /save changes/i });
    fireEvent.submit(saveBtn.closest('form')!);
    expect(onSave).not.toHaveBeenCalled();

    const scopeDialog = screen.getByRole('alertdialog');
    expect(scopeDialog).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /only this occurrence/i })).toBeChecked();

    // Confirm default ('only-this')
    fireEvent.click(screen.getByRole('button', { name: /save changes/i }));
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave.mock.calls[0][1]).toBe('only-this');

    // Submit again and choose 'this-and-future'
    fireEvent.submit(saveBtn.closest('form')!);
    fireEvent.click(screen.getByRole('radio', { name: /this and all future occurrences/i }));
    fireEvent.click(screen.getByRole('button', { name: /save changes/i }));
    expect(onSave).toHaveBeenCalledTimes(2);
    expect(onSave.mock.calls[1][1]).toBe('this-and-future');

    // Submit again and choose 'all'
    fireEvent.submit(saveBtn.closest('form')!);
    fireEvent.click(screen.getByRole('radio', { name: /all occurrences in this series/i }));
    fireEvent.click(screen.getByRole('button', { name: /save changes/i }));
    expect(onSave).toHaveBeenCalledTimes(3);
    expect(onSave.mock.calls[2][1]).toBe('all');
  });

  it('locks recurrence switch, disables transfer, and prompts only for this-and-future or all when isRuleEdit is true', () => {
    vi.setSystemTime(parseLocalDate('2026-04-01'));
    const onSave = vi.fn();
    const onOpenChange = vi.fn();
    const ruleAnchor = {
      id: '__rule_rule-cloud__',
      date: parseLocalDate('2026-01-15'),
      description: 'Cloud Storage Rule',
      typeId: 'bills',
      direction: 'expense' as const,
      value: 999,
      currency: 'USD' as const,
      accountId: 'test-checking',
      paymentMethodId: 'debit',
      recurring: { ruleId: 'rule-cloud', iteration: 1, total: 24, frequency: 'monthly' as const },
    };

    renderWithProviders(
      <TransactionFormDialog
        open={true}
        editing={{
          kind: 'recurring',
          ruleId: 'rule-cloud',
          series: [],
          anchorTransaction: ruleAnchor,
          isRuleEdit: true,
        }}
        defaultDate={defaultDate}
        onOpenChange={onOpenChange}
        onSave={onSave}
      />,
      { initialSettings },
    );

    expect(screen.getByRole('heading', { name: /edit recurring rule/i })).toBeInTheDocument();
    expect(screen.getByText(/apply changes from now on \(preserving past occurrences\)/i)).toBeInTheDocument();

    const repeatSwitch = screen.getByRole('switch', { name: /^repeat$/i });
    expect(repeatSwitch).toBeChecked();
    expect(repeatSwitch).toBeDisabled();
    expect(screen.getByRole('radio', { name: /transfer/i })).toBeDisabled();

    fireEvent.change(screen.getByLabelText(/description/i), { target: { value: 'Cloud Storage Pro' } });
    const saveBtn = screen.getByRole('button', { name: /save changes/i });
    fireEvent.submit(saveBtn.closest('form')!);

    // Scope confirmation dialog opens with only 'this-and-future' (default) and 'all'
    expect(onSave).not.toHaveBeenCalled();
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();
    expect(screen.queryByRole('radio', { name: /only this occurrence/i })).not.toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /this and all future occurrences/i })).toBeChecked();

    fireEvent.click(screen.getByRole('button', { name: /save changes/i }));
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave.mock.calls[0][0].kind).toBe('recurring');
    expect(onSave.mock.calls[0][0].transaction.description).toBe('Cloud Storage Pro');
    expect(onSave.mock.calls[0][1]).toBe('this-and-future');

    // Submit again and pick 'all'
    fireEvent.submit(saveBtn.closest('form')!);
    fireEvent.click(screen.getByRole('radio', { name: /all occurrences in this series/i }));
    fireEvent.click(screen.getByRole('button', { name: /save changes/i }));
    expect(onSave).toHaveBeenCalledTimes(2);
    expect(onSave.mock.calls[1][1]).toBe('all');

    // Cancel closes the dialog via onOpenChange(false)
    fireEvent.click(screen.getByRole('button', { name: /^cancel$/i }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('defaults to all scope and hides this-and-future when editing a naturally ended rule directly', () => {
    vi.setSystemTime(parseLocalDate('2026-12-23'));
    const onSave = vi.fn();
    const endedAnchor = {
      id: '__rule_rule-ended__',
      date: parseLocalDate('2026-01-15'),
      description: 'Old Installment Rule',
      typeId: 'bills',
      direction: 'expense' as const,
      value: 999,
      currency: 'USD' as const,
      accountId: 'test-checking',
      paymentMethodId: 'debit',
      recurring: { ruleId: 'rule-ended', iteration: 1, total: 3, frequency: 'monthly' as const },
    };

    renderWithProviders(
      <TransactionFormDialog
        open={true}
        editing={{
          kind: 'recurring',
          ruleId: 'rule-ended',
          series: [],
          anchorTransaction: endedAnchor,
          isRuleEdit: true,
        }}
        defaultDate={defaultDate}
        onOpenChange={vi.fn()}
        onSave={onSave}
      />,
      { initialSettings },
    );

    expect(screen.getByText(/this rule has already ended/i)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/description/i), { target: { value: 'Extended Installment Rule' } });
    fireEvent.submit(screen.getByRole('button', { name: /save changes/i }).closest('form')!);

    expect(screen.getByRole('alertdialog')).toBeInTheDocument();
    expect(screen.queryByRole('radio', { name: /only this occurrence/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('radio', { name: /this and all future occurrences/i })).not.toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /all occurrences in this series/i })).toBeChecked();

    fireEvent.click(screen.getByRole('button', { name: /save changes/i }));
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave.mock.calls[0][0].kind).toBe('recurring');
    expect(onSave.mock.calls[0][1]).toBe('all');
  });

  it('supports day/month current-year date autofill and inline type-to-filter selection for category, account, and payment method', () => {
    const onSave = vi.fn();
    const currentYear = new Date().getFullYear();

    renderWithProviders(
      <TransactionFormDialog
        open={true}
        editing={null}
        defaultDate={defaultDate}
        defaultAccount="test-checking"
        onOpenChange={vi.fn()}
        onSave={onSave}
      />,
      { initialSettings },
    );

    fireEvent.change(screen.getByLabelText(/description/i), { target: { value: 'Quick Lunch' } });
    fireEvent.change(document.getElementById('transaction-value') as HTMLInputElement, { target: { value: '24.00' } });

    // Type only month/day in date input and blur -> autofills current year
    const dateInput = document.getElementById('transaction-date') as HTMLInputElement;
    fireEvent.focus(dateInput);
    fireEvent.change(dateInput, { target: { value: '04/09' } });
    fireEvent.blur(dateInput);
    expect(dateInput.value).toBe(`04/09/${currentYear}`);

    // Type into Category and confirm first match with Enter
    const categoryInput = screen.getByRole('combobox', { name: /category/i });
    fireEvent.focus(categoryInput);
    fireEvent.change(categoryInput, { target: { value: 'food' } });
    fireEvent.keyDown(categoryInput, { key: 'Enter' });
    expect(categoryInput).toHaveValue('Food & Dining');

    // Type into Account and confirm first match with Tab
    const accountInput = screen.getByRole('combobox', { name: /account/i });
    fireEvent.focus(accountInput);
    fireEvent.change(accountInput, { target: { value: 'sav' } });
    fireEvent.keyDown(accountInput, { key: 'Tab' });
    fireEvent.blur(accountInput);
    expect(accountInput).toHaveValue('Savings Fund');

    // Type into Form of Payment and confirm first match with Enter
    const paymentInput = screen.getByRole('combobox', { name: /form of payment/i });
    fireEvent.focus(paymentInput);
    fireEvent.change(paymentInput, { target: { value: 'none' } });
    fireEvent.keyDown(paymentInput, { key: 'Enter' });
    expect(paymentInput).toHaveValue('None');

    const submitBtn = screen.getByRole('button', { name: /^add transaction$/i });
    fireEvent.submit(submitBtn.closest('form')!);

    expect(onSave).toHaveBeenCalledTimes(1);
    const draft = onSave.mock.calls[0][0];
    expect(draft.kind).toBe('single');
    expect(draft.transaction.date.getFullYear()).toBe(currentYear);
    expect(draft.transaction.date.getMonth()).toBe(3);
    expect(draft.transaction.date.getDate()).toBe(9);
    expect(draft.transaction.typeId).toBe('food-dining');
    expect(draft.transaction.accountId).toBe('test-savings');
    expect(draft.transaction.paymentMethodId).toBeUndefined();
  });
});
