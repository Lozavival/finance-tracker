import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import {
  BalanceProjectionChart,
  BalanceTooltip,
  SeriesGradients,
  renderActiveDot,
} from '@/features/accounts/BalanceProjectionChart';
import { renderWithProviders } from '../../helpers/render-with-providers';

describe('BalanceProjectionChart Component', () => {
  it('returns null when series is empty', () => {
    const { container } = renderWithProviders(
      <BalanceProjectionChart series={[]} today={new Date(2026, 5, 10)} currency="USD" />,
    );
    expect(container.querySelector('.recharts-responsive-container')).toBeNull();
  });

  it('renders cyan gradient for non-negative bounds', () => {
    const { container } = render(
      <svg>
        <defs>
          <SeriesGradients idPrefix="pos" min={0} max={15000} opacity={0.3} />
        </defs>
      </svg>,
    );

    const stops = Array.from(container.querySelectorAll('linearGradient stop')).map(s => s.getAttribute('stop-color'));
    expect(stops).toContain('var(--theme-cyan)');
    expect(stops).not.toContain('var(--theme-red)');
  });

  it('renders red gradient for all-negative bounds', () => {
    const { container } = render(
      <svg>
        <defs>
          <SeriesGradients idPrefix="neg" min={-10000} max={-5000} opacity={0.3} />
        </defs>
      </svg>,
    );

    const stops = Array.from(container.querySelectorAll('linearGradient stop')).map(s => s.getAttribute('stop-color'));
    expect(stops).toContain('var(--theme-red)');
    expect(stops).not.toContain('var(--theme-cyan)');
  });

  it('renders split fill and stroke gradients for zero-crossing bounds', () => {
    const { container } = render(
      <svg>
        <defs>
          <SeriesGradients idPrefix="cross" min={-5000} max={10000} opacity={0.3} />
        </defs>
      </svg>,
    );

    const gradientIds = Array.from(container.querySelectorAll('linearGradient')).map(g => g.getAttribute('id'));
    expect(gradientIds).toEqual(['cross-fill', 'cross-stroke']);

    const stops = Array.from(container.querySelectorAll('linearGradient stop')).map(s => s.getAttribute('stop-color'));
    expect(stops).toContain('var(--theme-cyan)');
    expect(stops).toContain('var(--theme-red)');
  });

  it('colors activeDot red for negative points and cyan for non-negative points', () => {
    const { container, rerender } = render(<svg>{renderActiveDot({ cx: 10, cy: 20, value: [0, -2500] })}</svg>);
    expect(container.querySelector('circle')).toHaveAttribute('fill', 'var(--theme-red)');

    rerender(<svg>{renderActiveDot({ cx: 10, cy: 20, value: [0, 0] })}</svg>);
    expect(container.querySelector('circle')).toHaveAttribute('fill', 'var(--theme-cyan)');

    rerender(<svg>{renderActiveDot({ cx: 10, cy: 20, value: 3000 })}</svg>);
    expect(container.querySelector('circle')).toHaveAttribute('fill', 'var(--theme-cyan)');
  });

  it('renders BalanceTooltip with date and value colored by sign', () => {
    const formatCents = (cents: number) => (cents < 0 ? `-$${Math.abs(cents) / 100}` : `$${cents / 100}`);

    const { rerender } = render(
      <BalanceTooltip
        active={true}
        label="Jun 10"
        payload={[{ value: -2500 }]}
        currency="USD"
        formatCents={formatCents}
      />,
    );

    expect(screen.getByText('Jun 10')).toBeInTheDocument();
    expect(screen.getByText('-$25')).toHaveClass('text-theme-red');

    rerender(
      <BalanceTooltip
        active={true}
        label="Jun 11"
        payload={[{ value: 0 }]}
        currency="USD"
        formatCents={formatCents}
      />,
    );
    expect(screen.getByText('$0')).toHaveClass('text-theme-cyan');

    rerender(
      <BalanceTooltip active={false} label="Jun 11" payload={[{ value: 0 }]} currency="USD" formatCents={formatCents} />,
    );
    expect(screen.queryByText('Jun 11')).toBeNull();
  });
});
