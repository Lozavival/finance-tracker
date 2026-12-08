import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React from 'react';
import { screen, fireEvent, waitFor } from '@testing-library/react';
import { DateField } from '@/components/shared/DateField';
import { renderWithProviders } from '../../helpers/render-with-providers';
import { parseLocalDate } from '@/data/dates';

describe('DateField Component', () => {
  const originalMatchMedia = window.matchMedia;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      value: originalMatchMedia,
    });
  });

  it('renders a single masked text input with conventional format cue and calendar trigger', () => {
    renderWithProviders(<DateField placeholder="Choose date" value={undefined} onChange={vi.fn()} />);

    const input = screen.getByRole('textbox', { name: 'Choose date' });
    expect(input).toHaveAttribute('placeholder', 'Choose date (MM/DD/YYYY)');
    expect(screen.getByRole('button', { name: /open calendar/i })).toBeInTheDocument();
  });

  it('allows manual typing with auto-masking and emits valid parsed Date', () => {
    const onChange = vi.fn();
    renderWithProviders(<DateField placeholder="Choose date" value={undefined} onChange={onChange} />);

    const input = screen.getByRole('textbox', { name: 'Choose date' }) as HTMLInputElement;
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: '03' } });
    expect(input.value).toBe('03/');

    fireEvent.change(input, { target: { value: '03/15' } });
    expect(input.value).toBe('03/15/');

    fireEvent.change(input, { target: { value: '03/15/2026' } });
    expect(input.value).toBe('03/15/2026');
    expect(onChange).toHaveBeenCalledTimes(1);
    const emitted = onChange.mock.calls[0][0] as Date;
    expect(emitted.getFullYear()).toBe(2026);
    expect(emitted.getMonth()).toBe(2);
    expect(emitted.getDate()).toBe(15);
  });

  it('validates invalid and disabled dates on the fly without calling onChange', () => {
    const onChange = vi.fn();
    const minDate = parseLocalDate('2026-03-10');

    renderWithProviders(
      <DateField placeholder="Choose date" value={undefined} minDate={minDate} onChange={onChange} />,
    );

    const input = screen.getByRole('textbox', { name: 'Choose date' });
    fireEvent.focus(input);

    // Invalid month immediately flagged
    fireEvent.change(input, { target: { value: '15' } });
    expect(screen.getByRole('alert')).toHaveTextContent(/valid month/i);
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(onChange).not.toHaveBeenCalled();

    // Disabled date (before minDate) immediately flagged
    fireEvent.change(input, { target: { value: '03/05/2026' } });
    expect(screen.getByRole('alert')).toHaveTextContent(/outside the allowed range/i);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('flags incomplete input on blur and restores formatted value when cleared', () => {
    const initial = parseLocalDate('2026-05-20');
    renderWithProviders(<DateField placeholder="Choose date" value={initial} onChange={vi.fn()} />);

    const input = screen.getByRole('textbox', { name: 'Choose date' }) as HTMLInputElement;
    expect(input.value).toBe('05/20/2026');

    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: '05/2' } });
    fireEvent.blur(input);
    expect(screen.getByRole('alert')).toHaveTextContent(/MM\/DD\/YYYY/);

    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: '' } });
    fireEvent.blur(input);
    expect(input.value).toBe('05/20/2026');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('supports Month & Year quick navigation and Today shortcut in calendar popover', async () => {
    const onChange = vi.fn();
    const initial = parseLocalDate('2026-03-15');
    renderWithProviders(<DateField placeholder="Choose date" value={initial} onChange={onChange} />);

    // Open via ArrowDown on input
    const input = screen.getByRole('textbox', { name: 'Choose date' });
    fireEvent.keyDown(input, { key: 'ArrowDown' });

    // Selected date summary displayed inside popover
    expect(await screen.findByText(/selected date/i)).toBeInTheDocument();

    // Switch to Year picker and jump to 2024
    fireEvent.click(screen.getByRole('button', { name: /select year/i }));
    fireEvent.click(await screen.findByRole('button', { name: '2024' }));

    // Switch to Month picker and jump to December
    fireEvent.click(screen.getByRole('button', { name: /select month/i }));
    fireEvent.click(await screen.findByRole('button', { name: /dec/i }));

    // Day 25 in Dec 2024 should now be visible and selectable
    const day25 = screen.getByRole('gridcell', { name: '25' });
    fireEvent.click(day25);

    await waitFor(() => {
      expect(onChange).toHaveBeenCalledTimes(1);
    });
    const picked = onChange.mock.calls[0][0] as Date;
    expect(picked.getFullYear()).toBe(2024);
    expect(picked.getMonth()).toBe(11);
    expect(picked.getDate()).toBe(25);
  });

  it('uses mobile bottom Sheet picker on phone viewports', async () => {
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      value: (query: string) => ({
        matches: query === '(max-width: 639px)',
        media: query,
        onchange: null,
        addListener: () => {},
        removeListener: () => {},
        addEventListener: () => {},
        removeEventListener: () => {},
        dispatchEvent: () => false,
      }),
    });

    const onChange = vi.fn();
    renderWithProviders(<DateField placeholder="Choose date" value={undefined} onChange={onChange} />);

    fireEvent.click(screen.getByRole('button', { name: /open calendar/i }));

    const sheet = await screen.findByRole('dialog');
    expect(sheet).toHaveAttribute('data-slot', 'sheet-content');

    fireEvent.click(screen.getByRole('button', { name: /^today$/i }));
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('re-validates typed input and emits onChange when minDate constraint relaxes', () => {
    const onChange = vi.fn();
    const onValidationChange = vi.fn();
    const strictMin = parseLocalDate('2026-02-01');
    const relaxedMin = parseLocalDate('2026-01-01');

    const { rerender } = renderWithProviders(
      <DateField
        placeholder="Choose date"
        value={parseLocalDate('2026-03-15')}
        minDate={strictMin}
        onChange={onChange}
        onValidationChange={onValidationChange}
      />,
    );

    const input = screen.getByRole('textbox', { name: 'Choose date' });
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: '01/15/2026' } });

    expect(screen.getByRole('alert')).toHaveTextContent(/outside the allowed range/i);
    expect(onChange).not.toHaveBeenCalled();

    rerender(
      <DateField
        placeholder="Choose date"
        value={parseLocalDate('2026-03-15')}
        minDate={relaxedMin}
        onChange={onChange}
        onValidationChange={onValidationChange}
      />,
    );

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(onChange).toHaveBeenCalledTimes(1);
    const emitted = onChange.mock.calls[0][0] as Date;
    expect(emitted.getFullYear()).toBe(2026);
    expect(emitted.getMonth()).toBe(0);
    expect(emitted.getDate()).toBe(15);
    expect(onValidationChange).toHaveBeenLastCalledWith({ isValid: true, status: 'valid', error: null });
  });
});
