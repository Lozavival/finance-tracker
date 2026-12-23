import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import { screen, fireEvent } from '@testing-library/react';
import { OptionSelect } from '@/components/shared/OptionSelect';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/primitives/dialog';
import { renderWithProviders } from '../../helpers/render-with-providers';

describe('OptionSelect Component', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const sampleOptions = [
    { value: 'food', label: 'Food' },
    { value: 'fast-food', label: 'Fast Food' },
    { value: 'alimentacao', label: 'Alimentação' },
    { value: 'credit', label: 'Cartão de Crédito' },
    { value: 'cash', label: 'Cash' },
    { value: 'groceries', label: 'Groceries' },
  ];

  it('renders an inline combobox with accessible label, current value, and toggle button', () => {
    renderWithProviders(
      <OptionSelect label="Category" value="food" options={sampleOptions} onChange={vi.fn()} />,
    );

    const combobox = screen.getByRole('combobox', { name: 'Category' });
    expect(combobox).toHaveValue('Food');
    expect(combobox).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByRole('button', { name: /toggle options/i })).toBeInTheDocument();
  });

  it('opens all options on focus and filters accent-insensitively with prefix matches ranked first', () => {
    renderWithProviders(
      <OptionSelect label="Category" value="cash" options={sampleOptions} onChange={vi.fn()} />,
    );

    const combobox = screen.getByRole('combobox', { name: 'Category' });
    fireEvent.focus(combobox);
    expect(combobox).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getAllByRole('option')).toHaveLength(sampleOptions.length);

    // Substring vs prefix ranking: "Food" starts with "food", "Fast Food" contains "food"
    fireEvent.change(combobox, { target: { value: 'food' } });
    const foodOptions = screen.getAllByRole('option');
    expect(foodOptions.map(el => el.textContent)).toEqual(['Food', 'Fast Food']);
    expect(foodOptions[0]).toHaveAttribute('data-highlighted', 'true');

    // Accent-insensitive filtering: "alimentacao" matches "Alimentação"
    fireEvent.change(combobox, { target: { value: 'alimentacao' } });
    const accented = screen.getAllByRole('option');
    expect(accented.map(el => el.textContent)).toEqual(['Alimentação']);
    expect(accented[0]).toHaveAttribute('data-highlighted', 'true');
  });

  it('commits highlighted first match on Enter without submitting enclosing form', () => {
    const onChange = vi.fn();
    const onSubmit = vi.fn(e => e.preventDefault());

    renderWithProviders(
      <form onSubmit={onSubmit}>
        <OptionSelect label="Category" value="cash" options={sampleOptions} onChange={onChange} />
      </form>,
    );

    const combobox = screen.getByRole('combobox', { name: 'Category' });
    fireEvent.focus(combobox);
    fireEvent.change(combobox, { target: { value: 'gro' } });

    const notPrevented = fireEvent.keyDown(combobox, { key: 'Enter' });
    expect(notPrevented).toBe(false);
    expect(onSubmit).not.toHaveBeenCalled();
    expect(onChange).toHaveBeenCalledWith('groceries');
    expect(combobox).toHaveAttribute('aria-expanded', 'false');
  });

  it('commits highlighted match on Tab and reverts unconfirmed text on generic blur', () => {
    const onChange = vi.fn();

    renderWithProviders(
      <OptionSelect label="Category" value="food" options={sampleOptions} onChange={onChange} />,
    );

    const combobox = screen.getByRole('combobox', { name: 'Category' });

    // Generic blur without Enter/Tab/click reverts to previous selection
    fireEvent.focus(combobox);
    fireEvent.change(combobox, { target: { value: 'gro' } });
    fireEvent.blur(combobox);
    expect(onChange).not.toHaveBeenCalled();
    expect(combobox).toHaveValue('Food');

    // Tab commits the first matching option
    fireEvent.focus(combobox);
    fireEvent.change(combobox, { target: { value: 'credito' } });
    fireEvent.keyDown(combobox, { key: 'Tab' });
    fireEvent.blur(combobox);
    expect(onChange).toHaveBeenCalledWith('credit');
  });

  it('does not commit when clearing query to empty and pressing Tab', () => {
    const onChange = vi.fn();

    renderWithProviders(
      <OptionSelect label="Category" value="cash" options={sampleOptions} onChange={onChange} />,
    );

    const combobox = screen.getByRole('combobox', { name: 'Category' });
    fireEvent.focus(combobox);
    fireEvent.change(combobox, { target: { value: '' } });
    fireEvent.keyDown(combobox, { key: 'Tab' });
    fireEvent.blur(combobox);

    expect(onChange).not.toHaveBeenCalled();
    expect(combobox).toHaveValue('Cash');
  });

  it('navigates options with ArrowDown/ArrowUp, selects on mouse click without premature blur revert, and closes on Escape', () => {
    const onChange = vi.fn();
    const onParentKeyDown = vi.fn();

    renderWithProviders(
      <div onKeyDown={onParentKeyDown}>
        <OptionSelect label="Category" value="food" options={sampleOptions} onChange={onChange} />
      </div>,
    );

    const combobox = screen.getByRole('combobox', { name: 'Category' });

    // Keyboard navigation from Food (index 0) -> Fast Food (index 1)
    fireEvent.focus(combobox);
    fireEvent.keyDown(combobox, { key: 'ArrowDown' });
    fireEvent.keyDown(combobox, { key: 'Enter' });
    expect(onChange).toHaveBeenCalledWith('fast-food');

    // Mouse click commits option cleanly despite mousedown preceding click
    fireEvent.focus(combobox);
    fireEvent.change(combobox, { target: { value: 'cas' } });
    const cashOpt = screen.getByRole('option', { name: 'Cash' });
    fireEvent.mouseDown(cashOpt);
    fireEvent.click(cashOpt);
    expect(onChange).toHaveBeenCalledWith('cash');

    // Escape closes list, reverts query, and stops propagation to parent dialog
    onParentKeyDown.mockClear();
    fireEvent.focus(combobox);
    fireEvent.change(combobox, { target: { value: 'gro' } });
    fireEvent.keyDown(combobox, { key: 'Escape' });
    expect(onParentKeyDown).not.toHaveBeenCalled();
    expect(combobox).toHaveAttribute('aria-expanded', 'false');
    expect(combobox).toHaveValue('Food');
  });

  it('shows empty message for non-matching query and reverts on Tab/blur', () => {
    const onChange = vi.fn();

    renderWithProviders(
      <OptionSelect label="Category" value="food" options={sampleOptions} onChange={onChange} />,
    );

    const combobox = screen.getByRole('combobox', { name: 'Category' });
    fireEvent.focus(combobox);
    fireEvent.change(combobox, { target: { value: 'zzzzz' } });

    expect(screen.queryAllByRole('option')).toHaveLength(0);
    expect(screen.getByText(/no matching options/i)).toBeInTheDocument();

    fireEvent.keyDown(combobox, { key: 'Tab' });
    fireEvent.blur(combobox);
    expect(onChange).not.toHaveBeenCalled();
    expect(combobox).toHaveValue('Food');
  });

  it('renders customContent overlay when resting, supports error and disabled states, and skips empty option values', () => {
    const onChange = vi.fn();

    const { rerender } = renderWithProviders(
      <OptionSelect
        label="Category"
        value="food"
        options={[
          { value: '', label: 'Invalid Empty' },
          { value: 'food', label: 'Food', customContent: <span>Custom Food Chip</span> },
        ]}
        error="Select a category."
        onChange={onChange}
      />,
    );

    expect(screen.getByText('Custom Food Chip')).toBeInTheDocument();
    expect(screen.getByText('Select a category.')).toBeInTheDocument();
    const combobox = screen.getByRole('combobox', { name: 'Category' });
    expect(combobox).toHaveAttribute('aria-invalid', 'true');

    fireEvent.focus(combobox);
    expect(screen.queryByRole('option', { name: 'Invalid Empty' })).not.toBeInTheDocument();

    rerender(
      <OptionSelect
        label="Category"
        value="food"
        options={[{ value: 'food', label: 'Food' }]}
        disabled={true}
        onChange={onChange}
      />,
    );
    expect(screen.getByRole('combobox', { name: 'Category' })).toBeDisabled();
  });

  it('guards IME composition, Shift+Tab, whitespace queries, toggle button, ARIA role hygiene, wheel propagation, and Escape inside a Radix Dialog', () => {
    const onChange = vi.fn();
    const onOpenChange = vi.fn();
    const onDocWheel = vi.fn();
    document.addEventListener('wheel', onDocWheel);

    try {
      renderWithProviders(
        <Dialog open={true} onOpenChange={onOpenChange}>
          <DialogContent>
            <DialogTitle>Test Dialog</DialogTitle>
            <DialogDescription>Dialog body</DialogDescription>
            <OptionSelect label="Category" value="food" options={sampleOptions} onChange={onChange} />
          </DialogContent>
        </Dialog>,
      );

      const combobox = screen.getByRole('combobox', { name: 'Category' });
      const toggleBtn = screen.getByRole('button', { name: /toggle options/i });

      // Radix Dialog auto-focuses the first focusable control (combobox), opening the list;
      // chevron toggle closes and reopens cleanly
      expect(combobox).toHaveAttribute('aria-expanded', 'true');
      fireEvent.click(toggleBtn);
      expect(combobox).toHaveAttribute('aria-expanded', 'false');
      fireEvent.click(toggleBtn);
      expect(combobox).toHaveAttribute('aria-expanded', 'true');

      // PopoverContent uses role="presentation" without conflicting tabindex="-1"
      const popoverContent = document.querySelector('[data-slot="popover-content"]') as HTMLElement;
      expect(popoverContent).toHaveAttribute('role', 'presentation');
      expect(popoverContent).not.toHaveAttribute('tabindex');

      // Native wheel event on listbox stops propagation before reaching document RemoveScroll listener
      const listbox = screen.getByRole('listbox', { name: 'Category' });
      listbox.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: 120 }));
      expect(onDocWheel).not.toHaveBeenCalled();

      // Mousedown on listbox container (padding/scrollbar area) keeps input focused and popover open
      expect(fireEvent.mouseDown(listbox)).toBe(false);
      expect(combobox).toHaveAttribute('aria-expanded', 'true');

      // IME composition Enter/Escape are ignored
      fireEvent.change(combobox, { target: { value: 'gro' } });
      fireEvent.keyDown(combobox, { key: 'Enter', isComposing: true });
      expect(onChange).not.toHaveBeenCalled();
      expect(combobox).toHaveAttribute('aria-expanded', 'true');

      fireEvent.keyDown(combobox, { key: 'Escape', isComposing: true });
      expect(combobox).toHaveAttribute('aria-expanded', 'true');

      // Shift+Tab reverts instead of committing
      fireEvent.keyDown(combobox, { key: 'Tab', shiftKey: true });
      fireEvent.blur(combobox);
      expect(onChange).not.toHaveBeenCalled();
      expect(combobox).toHaveValue('Food');

      // Whitespace-only query on Tab and Enter does not commit
      fireEvent.focus(combobox);
      fireEvent.change(combobox, { target: { value: '   ' } });
      fireEvent.keyDown(combobox, { key: 'Tab' });
      fireEvent.blur(combobox);
      expect(onChange).not.toHaveBeenCalled();

      fireEvent.focus(combobox);
      fireEvent.change(combobox, { target: { value: '   ' } });
      fireEvent.keyDown(combobox, { key: 'Enter' });
      expect(onChange).not.toHaveBeenCalled();

      // Escape inside a real Radix Dialog closes only the listbox, not the enclosing dialog
      fireEvent.focus(combobox);
      fireEvent.change(combobox, { target: { value: 'gro' } });
      fireEvent.keyDown(combobox, { key: 'Escape' });
      expect(combobox).toHaveAttribute('aria-expanded', 'false');
      expect(onOpenChange).not.toHaveBeenCalledWith(false);
      expect(combobox).toHaveValue('Food');

      // Chevron toggle closes when already open
      fireEvent.click(toggleBtn);
      expect(combobox).toHaveAttribute('aria-expanded', 'true');
      fireEvent.click(toggleBtn);
      expect(combobox).toHaveAttribute('aria-expanded', 'false');
    } finally {
      document.removeEventListener('wheel', onDocWheel);
    }
  });
});
