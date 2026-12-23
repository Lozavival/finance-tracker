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
    fireEvent.change(input, { target: { value: '05/' } });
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

  it('autofills current year on blur and Enter for partial day/month inputs without overwriting custom years', () => {
    const currentYear = new Date().getFullYear();
    const onChange = vi.fn();
    const onSubmit = vi.fn(e => e.preventDefault());

    renderWithProviders(
      <form onSubmit={onSubmit}>
        <DateField placeholder="Choose date" value={undefined} onChange={onChange} />
      </form>,
    );

    const input = screen.getByRole('textbox', { name: 'Choose date' }) as HTMLInputElement;

    // Autofill on blur with trailing slash
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: '03/15' } });
    expect(input.value).toBe('03/15/');
    expect(onChange).not.toHaveBeenCalled();

    fireEvent.blur(input);
    expect(input.value).toBe(`03/15/${currentYear}`);
    expect(onChange).toHaveBeenCalledTimes(1);
    const firstDate = onChange.mock.calls[0][0] as Date;
    expect(firstDate.getFullYear()).toBe(currentYear);
    expect(firstDate.getMonth()).toBe(2);
    expect(firstDate.getDate()).toBe(15);

    // Autofill single-digit segments on Enter without submitting the enclosing form
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: '4/7' } });
    const enterEvent = fireEvent.keyDown(input, { key: 'Enter' });
    expect(enterEvent).toBe(false); // preventDefault called
    expect(onSubmit).not.toHaveBeenCalled();
    expect(input.value).toBe(`04/07/${currentYear}`);
    expect(onChange).toHaveBeenCalledTimes(2);

    // Explicit custom year is preserved untouched
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: '08/22/2025' } });
    fireEvent.blur(input);
    expect(input.value).toBe('08/22/2025');
    expect((onChange.mock.calls[2][0] as Date).getFullYear()).toBe(2025);
  });

  it('autofills current year in pt-BR DMY order and validates disabled and leap-day edge cases', () => {
    vi.useFakeTimers();
    localStorage.setItem('finance-tracker_locale', 'pt-BR');
    try {
      vi.setSystemTime(new Date(2026, 5, 15, 12, 0, 0)); // Non-leap year 2026
      const onChange = vi.fn();
      const minDate = parseLocalDate('2026-03-10');

      renderWithProviders(
        <DateField placeholder="Escolher data" value={undefined} minDate={minDate} onChange={onChange} />,
      );

      const input = screen.getByRole('textbox', { name: 'Escolher data' }) as HTMLInputElement;

      // DMY valid autofill
      fireEvent.focus(input);
      fireEvent.change(input, { target: { value: '25/04' } });
      fireEvent.blur(input);
      expect(input.value).toBe('25/04/2026');
      expect(onChange).toHaveBeenCalledTimes(1);
      const emitted = onChange.mock.calls[0][0] as Date;
      expect(emitted.getFullYear()).toBe(2026);
      expect(emitted.getMonth()).toBe(3);
      expect(emitted.getDate()).toBe(25);

      // Autofilled date before minDate shows dateUnavailable and does not emit onChange
      fireEvent.focus(input);
      fireEvent.change(input, { target: { value: '05/01' } });
      fireEvent.blur(input);
      expect(input.value).toBe('05/01/2026');
      expect(screen.getByRole('alert')).toBeInTheDocument();
      expect(onChange).toHaveBeenCalledTimes(1);

      // Leap day in non-leap year displays autofilled year with invalidDate error
      fireEvent.focus(input);
      fireEvent.change(input, { target: { value: '29/02' } });
      fireEvent.blur(input);
      expect(input.value).toBe('29/02/2026');
      expect(screen.getByRole('alert')).toHaveTextContent(/data válida/i);
      expect(onChange).toHaveBeenCalledTimes(1);

      // Pressing Enter on invalid/disabled partial date prevents premature form submission
      const onSubmit = vi.fn(e => e.preventDefault());
      renderWithProviders(
        <form onSubmit={onSubmit}>
          <DateField placeholder="Data com limite" value={undefined} minDate={minDate} onChange={onChange} />
        </form>,
      );
      const boundedInput = screen.getByRole('textbox', { name: 'Data com limite' }) as HTMLInputElement;
      fireEvent.focus(boundedInput);
      fireEvent.change(boundedInput, { target: { value: '05/01' } });
      expect(fireEvent.keyDown(boundedInput, { key: 'Enter' })).toBe(false);
      expect(onSubmit).not.toHaveBeenCalled();
      expect(boundedInput.value).toBe('05/01/2026');
      expect(onChange).toHaveBeenCalledTimes(1);
    } finally {
      localStorage.removeItem('finance-tracker_locale');
      vi.useRealTimers();
    }
  });
});
