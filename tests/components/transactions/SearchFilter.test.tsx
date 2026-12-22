import { describe, it, expect, vi } from 'vitest';
import React from 'react';
import { screen, fireEvent } from '@testing-library/react';
import { SearchFilter } from '@/features/transactions/SearchFilter';
import { renderWithProviders } from '../../helpers/render-with-providers';

describe('SearchFilter Component', () => {
  it('emits plain typing changes immediately', () => {
    const onChange = vi.fn();
    renderWithProviders(<SearchFilter value="" onChange={onChange} />);

    const input = screen.getByRole('textbox');
    fireEvent.change(input, { target: { value: 'mario' } });

    expect(input).toHaveValue('mario');
    expect(onChange).toHaveBeenCalledWith('mario');
  });

  it('buffers IME / dead-key composition and emits the final accented value on compositionEnd', () => {
    const onChange = vi.fn();
    renderWithProviders(<SearchFilter value="" onChange={onChange} />);

    const input = screen.getByRole('textbox');

    fireEvent.compositionStart(input);
    fireEvent.change(input, { target: { value: 'caf´' } });

    expect(input).toHaveValue('caf´');
    expect(onChange).not.toHaveBeenCalled();

    fireEvent.change(input, { target: { value: 'café' } });
    fireEvent.compositionEnd(input, { target: { value: 'café' } });

    expect(input).toHaveValue('café');
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith('café');
  });

  it('ignores standalone whitespace-only input while preserving trailing spaces for multi-word queries', () => {
    const onChange = vi.fn();
    renderWithProviders(<SearchFilter value="" onChange={onChange} />);

    const input = screen.getByRole('textbox');
    fireEvent.change(input, { target: { value: ' ' } });

    expect(input).toHaveValue('');
    expect(screen.queryByRole('button', { name: /clear/i })).not.toBeInTheDocument();
    expect(onChange).not.toHaveBeenCalled();

    fireEvent.change(input, { target: { value: 'pão ' } });
    expect(input).toHaveValue('pão ');
    expect(onChange).toHaveBeenCalledWith('pão ');
  });

  it('clears input and emits empty string when replacing a query with whitespace', () => {
    const onChange = vi.fn();
    renderWithProviders(<SearchFilter value="mario" onChange={onChange} />);

    const input = screen.getByRole('textbox');
    fireEvent.change(input, { target: { value: ' ' } });

    expect(input).toHaveValue('');
    expect(onChange).toHaveBeenCalledWith('');
  });

  it('does not clobber composing draft on external value updates', () => {
    const onChange = vi.fn();
    const { rerender } = renderWithProviders(<SearchFilter value="mario" onChange={onChange} />);

    const input = screen.getByRole('textbox');
    fireEvent.compositionStart(input);
    fireEvent.change(input, { target: { value: 'caf´' } });

    rerender(<SearchFilter value="pão" onChange={onChange} />);
    expect(input).toHaveValue('caf´');

    fireEvent.compositionEnd(input, { target: { value: 'café' } });
    expect(input).toHaveValue('café');
    expect(onChange).toHaveBeenCalledWith('café');
  });

  it('clears draft and resets composition flag when clear button is clicked mid-composition', () => {
    const onChange = vi.fn();
    renderWithProviders(<SearchFilter value="caf" onChange={onChange} />);

    const input = screen.getByRole('textbox');
    fireEvent.compositionStart(input);
    fireEvent.change(input, { target: { value: 'caf´' } });

    fireEvent.click(screen.getByRole('button', { name: /clear/i }));
    expect(input).toHaveValue('');
    expect(onChange).toHaveBeenLastCalledWith('');

    onChange.mockClear();
    fireEvent.change(input, { target: { value: 'tea' } });
    expect(onChange).toHaveBeenCalledWith('tea');
  });

  it('skips redundant onChange calls when dead-key composition cancels to previous value', () => {
    const onChange = vi.fn();
    renderWithProviders(<SearchFilter value="caf" onChange={onChange} />);

    const input = screen.getByRole('textbox');
    fireEvent.compositionStart(input);
    fireEvent.change(input, { target: { value: 'caf´' } });
    fireEvent.compositionEnd(input, { target: { value: 'caf' } });

    expect(onChange).not.toHaveBeenCalled();
  });

  it('syncs external value changes when not composing', () => {
    const onChange = vi.fn();
    const { rerender } = renderWithProviders(<SearchFilter value="mario" onChange={onChange} />);

    const input = screen.getByRole('textbox');
    expect(input).toHaveValue('mario');

    rerender(<SearchFilter value="pão" onChange={onChange} />);
    expect(input).toHaveValue('pão');
  });

  it('clears the input and notifies parent when the clear button is clicked', () => {
    const onChange = vi.fn();
    renderWithProviders(<SearchFilter value="café" onChange={onChange} />);

    const clearBtn = screen.getByRole('button', { name: /clear/i });
    fireEvent.click(clearBtn);

    expect(screen.getByRole('textbox')).toHaveValue('');
    expect(onChange).toHaveBeenCalledWith('');
  });
});
