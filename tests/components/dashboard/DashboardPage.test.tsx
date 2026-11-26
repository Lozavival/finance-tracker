import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import { screen, waitFor } from '@testing-library/react';
import { DashboardPage } from '@/features/dashboard/DashboardPage';
import { InMemoryFinanceRepository } from '@/data/repository';
import { renderWithProviders } from '../../helpers/render-with-providers';

describe('DashboardPage Component', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('defaults currency scope to All (Converted) once workspace exchange rate hydrates after initial mount', async () => {
    const repository = new InMemoryFinanceRepository('development');
    await repository.updatePreferences({
      exchangeRate: {
        rate: 5.5,
        source: 'manual',
        updatedAt: new Date().toISOString(),
      },
    });

    renderWithProviders(<DashboardPage />, { repository });

    // Wait for workspace hydration so the "All (Converted)" scope button renders and becomes active
    await waitFor(() => {
      const allBtn = screen.getByRole('button', { name: /all \(converted\)/i });
      expect(allBtn).toBeInTheDocument();
      expect(allBtn.className).toContain('bg-theme-cyan/20');
    });
  });

  it('loads historical transactions beyond the 90-day cutoff for the 6-month Cash Flow Trends window', async () => {
    const repository = new InMemoryFinanceRepository('development');
    const fetchSpy = vi.spyOn(repository, 'fetchTransactions');

    renderWithProviders(<DashboardPage />, { repository });

    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith({});
    });
  });
});
