import { describe, it, expect } from 'vitest';
import { screen } from '@testing-library/react';
import { AccountForecastStrip } from '@/features/accounts/AccountForecastStrip';
import { renderWithProviders } from '../../helpers/render-with-providers';

describe('AccountForecastStrip Component', () => {
  it('renders positive primary totals in cyan and exposes breakdown title attribute', () => {
    renderWithProviders(
      <AccountForecastStrip
        balanceLabel="Current Balance"
        primary={{
          currency: 'USD',
          totals: { current: 10000, upcomingIn: 5000, upcomingOut: -2000, projected: 13000 },
        }}
        breakdowns={[
          {
            currency: 'BRL',
            totals: { current: 20000, upcomingIn: 1000, upcomingOut: -500, projected: 20500 },
          },
          {
            currency: 'USD',
            totals: { current: 6000, upcomingIn: 4800, upcomingOut: -1900, projected: 8900 },
          },
        ]}
      />,
    );

    const projectedLabel = screen.getByText('Projected');
    const projectedCard = projectedLabel.closest('[data-slot="card"]');
    expect(projectedCard).toHaveClass('bg-theme-cyan/10', 'border-theme-cyan/30');
    expect(projectedLabel).toHaveClass('text-theme-cyan');

    const projectedValue = screen.getByTitle('$130.00');
    expect(projectedValue).toHaveClass('text-theme-cyan');

    const breakdownLine = screen.getByText(/R\$\s*205\.00\s*·\s*\$89\.00/);
    expect(breakdownLine).toHaveAttribute('title', breakdownLine.textContent ?? '');
  });

  it('styles projected card and value in theme-red when primary projected balance is negative', () => {
    renderWithProviders(
      <AccountForecastStrip
        balanceLabel="Current Balance"
        primary={{
          currency: 'USD',
          totals: { current: 1000, upcomingIn: 0, upcomingOut: -5000, projected: -4000 },
        }}
      />,
    );

    const projectedLabel = screen.getByText('Projected');
    const projectedCard = projectedLabel.closest('[data-slot="card"]');
    expect(projectedCard).toHaveClass('bg-theme-red/10', 'border-theme-red/30');
    expect(projectedLabel).toHaveClass('text-theme-red');

    const projectedValue = screen.getByTitle('-$40.00');
    expect(projectedValue).toHaveClass('text-theme-red');
  });

  it('colors only negative currency rows in theme-red in breakdown-only mode', () => {
    renderWithProviders(
      <AccountForecastStrip
        balanceLabel="Total Balance"
        breakdowns={[
          {
            currency: 'BRL',
            totals: { current: 1000, upcomingIn: 0, upcomingOut: -2500, projected: -1500 },
          },
          {
            currency: 'USD',
            totals: { current: 5000, upcomingIn: 1000, upcomingOut: 0, projected: 6000 },
          },
        ]}
      />,
    );

    const projectedLabel = screen.getByText('Projected');
    const projectedCard = projectedLabel.closest('[data-slot="card"]');
    expect(projectedCard).toHaveClass('bg-theme-red/10', 'border-theme-red/30');

    const negativeRow = screen.getByTitle(/-R\$\s*15\.00/);
    const positiveRow = screen.getByTitle('$60.00');
    expect(negativeRow).toHaveClass('text-theme-red');
    expect(positiveRow).toHaveClass('text-theme-cyan');
  });
});
