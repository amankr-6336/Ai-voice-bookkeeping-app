import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Customer, Item } from '../../types/database';
import type { RushStagingEntry } from '../rush/rushService';
import {
  computeCatalogMargins,
  fetchDashboardMetrics,
} from './dashboardService';

const mockFrom = vi.fn();

vi.mock('../../lib/supabase', () => ({
  getSupabaseClient: () => ({
    from: (...args: unknown[]) => mockFrom(...args),
  }),
}));

const ITEMS: Item[] = [
  {
    id: 'i1',
    shop_id: 'shop-1',
    name: 'Chawal',
    aliases: ['चावल'],
    unit: 'kg',
    cost_price: 40,
    selling_price: 48,
    stock: 50,
    low_stock_threshold: 10,
    created_at: '2026-11-26T00:00:00Z',
  },
  {
    id: 'i2',
    shop_id: 'shop-1',
    name: 'Doodh',
    aliases: ['दूध'],
    unit: 'litre',
    cost_price: 52,
    selling_price: 60,
    stock: 3,
    low_stock_threshold: 5,
    created_at: '2026-11-26T00:00:00Z',
  },
];

const CUSTOMERS: Customer[] = [
  {
    id: 'c1',
    shop_id: 'shop-1',
    name: 'Ramesh Kumar',
    phone: null,
    balance: 1200,
    created_at: '2026-11-26T00:00:00Z',
  },
];

describe('dashboardService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('computes per-item catalog margins accurately', () => {
    const margins = computeCatalogMargins(ITEMS);
    expect(margins[0].name).toBe('Chawal');
    expect(margins[0].marginPerUnit).toBe(8);
    expect(margins[0].marginPct).toBeCloseTo(16.7, 1);
  });

  it('aggregates confirmed 7-day sales, today profit, top items, and separates pending rush entries', async () => {
    const now = new Date('2026-11-26T14:00:00');
    const yesterday = new Date('2026-11-25T11:00:00');

    mockFrom.mockImplementation((table: string) => {
      if (table === 'bills') {
        return {
          select: () => ({
            eq: () => ({
              gte: async () => ({
                data: [
                  { id: 'b-today', total: 4200, created_at: now.toISOString() },
                  { id: 'b-yest', total: 1000, created_at: yesterday.toISOString() },
                ],
                error: null,
              }),
            }),
          }),
        };
      }
      if (table === 'ledger_entries') {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                gte: async () => ({
                  data: [{ amount: 300, created_at: now.toISOString() }],
                  error: null,
                }),
              }),
            }),
          }),
        };
      }
      if (table === 'sale_items') {
        return {
          select: () => ({
            in: async () => ({
              data: [
                {
                  bill_id: 'b-today',
                  item_id: 'i1',
                  quantity: 50,
                  unit_price: 84,
                  cost_price_at_sale: 40,
                  items: { name: 'Chawal', unit: 'kg' },
                },
                {
                  bill_id: 'b-yest',
                  item_id: 'i2',
                  quantity: 10,
                  unit_price: 100,
                  cost_price_at_sale: 52,
                  items: { name: 'Doodh', unit: 'litre' },
                },
              ],
              error: null,
            }),
          }),
        };
      }
      throw new Error(`Unexpected table ${table}`);
    });

    const pendingRush: RushStagingEntry[] = [
      {
        id: 'r1',
        shop_id: 'shop-1',
        mode: 'rush',
        audio_path: 'shop-1/r1.webm',
        recorded_at: now.toISOString(),
        transcript: 'chawal 10',
        parsed_json: {
          intent: 'sale',
          customer_name: null,
          items: [
            {
              name: 'Chawal',
              quantity: 10,
              unit: 'kg',
              price_override: 110,
              cost_price: null,
              selling_price: 48,
            },
          ],
          amount: 1100,
          payment_method: 'cash',
          query_type: null,
          confidence: 0.7,
          needs_clarification: null,
        },
        confidence: 0.7,
        flags: [],
        status: 'pending',
        created_at: now.toISOString(),
      },
    ];

    const metrics = await fetchDashboardMetrics({
      shopId: 'shop-1',
      items: ITEMS,
      customers: CUSTOMERS,
      pendingRushEntries: pendingRush,
      now,
    });

    expect(metrics.todaySales).toBe(4200);
    // Today profit: 4200 - (50*40) - 300 = 1900
    expect(metrics.todayProfit).toBe(1900);
    expect(metrics.todayExpenses).toBe(300);
    expect(metrics.udhaarOutstanding).toBe(1200);
    expect(metrics.pendingVerificationAmount).toBe(1100);
    expect(metrics.pendingVerificationCount).toBe(1);
    expect(metrics.lowStockCount).toBe(1);
    expect(metrics.salesLast7Days).toHaveLength(7);
    expect(metrics.topItemsByProfit[0].itemName).toBe('Chawal');
    expect(metrics.topItemsByProfit[0].profit).toBe(2200);
  });
});
