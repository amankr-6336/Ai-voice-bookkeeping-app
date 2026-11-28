import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DashboardScreen } from './DashboardScreen';

const mockFetchDashboardMetrics = vi.fn();

vi.mock('./dashboardService', async () => {
  const actual = await vi.importActual<typeof import('./dashboardService')>(
    './dashboardService',
  );
  return {
    ...actual,
    fetchDashboardMetrics: (...args: unknown[]) =>
      mockFetchDashboardMetrics(...args),
  };
});

describe('DashboardScreen', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders all 6 cards, 7-day sales chart, top profit items, and per-item margins', async () => {
    const user = userEvent.setup();
    const onOpenReview = vi.fn();
    const onOpenInventory = vi.fn();

    mockFetchDashboardMetrics.mockResolvedValueOnce({
      todaySales: 4200,
      todayBillsCount: 12,
      todayExpenses: 300,
      todayCogs: 2000,
      todayProfit: 1900,
      udhaarOutstanding: 1200,
      pendingVerificationAmount: 1100,
      pendingVerificationCount: 3,
      lowStockCount: 2,
      salesLast7Days: [
        { dateKey: '2026-11-20', label: 'शुक्र', sales: 1500, billsCount: 4 },
        { dateKey: '2026-11-21', label: 'शनि', sales: 2100, billsCount: 6 },
        { dateKey: '2026-11-22', label: 'रवि', sales: 1800, billsCount: 5 },
        { dateKey: '2026-11-23', label: 'सोम', sales: 0, billsCount: 0 },
        { dateKey: '2026-11-24', label: 'मंगल', sales: 3200, billsCount: 8 },
        { dateKey: '2026-11-25', label: 'बुध', sales: 2800, billsCount: 7 },
        { dateKey: '2026-11-26', label: 'गुरु', sales: 4200, billsCount: 12 },
      ],
      topItemsByProfit: [
        {
          itemId: 'i1',
          itemName: 'Chawal',
          unit: 'kg',
          unitsSold: 40,
          revenue: 1920,
          cogs: 1600,
          profit: 320,
          marginPct: 16.7,
        },
      ],
      itemMargins: [
        {
          itemId: 'i1',
          name: 'Chawal',
          unit: 'kg',
          costPrice: 40,
          sellingPrice: 48,
          marginPerUnit: 8,
          marginPct: 16.7,
        },
      ],
    });

    render(
      <DashboardScreen
        shopId="shop-1"
        items={[]}
        customers={[]}
        pendingRushEntries={[]}
        onOpenReview={onOpenReview}
        onOpenInventory={onOpenInventory}
      />,
    );

    expect((await screen.findAllByText('₹4200')).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('₹1900')).toBeInTheDocument();
    expect(screen.getByText('₹300')).toBeInTheDocument();
    expect(screen.getByText('₹1200')).toBeInTheDocument();
    expect(screen.getByText('₹1100')).toBeInTheDocument();
    expect(screen.getByText(/3 पेंडिंग एंट्री/i)).toBeInTheDocument();
    expect(screen.getByText('16.7% मार्जिन')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /सत्यापन बाकी/i }));
    expect(onOpenReview).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: /कम स्टॉक सामान/i }));
    expect(onOpenInventory).toHaveBeenCalledTimes(1);
  });
});
