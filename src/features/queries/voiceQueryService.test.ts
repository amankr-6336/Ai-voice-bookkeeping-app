import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Customer, ExtractionResult, Item } from '../../types/database';
import { executeVoiceQuery, fetchEndOfDaySummary } from './voiceQueryService';

const mockFrom = vi.fn();

vi.mock('../../lib/supabase', () => ({
  getSupabaseClient: () => ({
    from: (...args: unknown[]) => mockFrom(...args),
  }),
}));

const ITEMS: Item[] = [
  {
    id: 'item-1',
    shop_id: 'shop-1',
    name: 'Chawal',
    aliases: ['चावल'],
    unit: 'kg',
    cost_price: 40,
    selling_price: 48,
    stock: 20,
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
    balance: 700,
    created_at: '2026-11-26T00:00:00Z',
  },
  {
    id: 'c2',
    shop_id: 'shop-1',
    name: 'Ramesh Gupta',
    phone: null,
    balance: 500,
    created_at: '2026-11-26T00:00:00Z',
  },
];

function makeQuery(query_type: ExtractionResult['query_type'], customer_name: string | null = null): ExtractionResult {
  return {
    intent: 'query',
    customer_name,
    items: [],
    amount: null,
    payment_method: null,
    query_type,
    confidence: 0.95,
    needs_clarification: null,
  };
}

describe('voiceQueryService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('computes today_sales, profit (sales - cogs - expenses), and EOD summary from SQL tables', async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === 'bills') {
        return {
          select: () => ({
            eq: () => ({
              gte: async () => ({
                data: [{ id: 'b1', total: 8400 }],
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
                  data: [{ amount: 500, category: 'bijli' }],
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
                  item_id: 'item-1',
                  quantity: 100,
                  cost_price_at_sale: 60,
                  items: { name: 'Chawal' },
                },
              ],
              error: null,
            }),
          }),
        };
      }
      throw new Error(`Unexpected table ${table}`);
    });

    const profitAnswer = await executeVoiceQuery(
      'shop-1',
      makeQuery('profit'),
      ITEMS,
      CUSTOMERS,
    );
    // 8400 - (100 * 60) - 500 = 1900
    expect(profitAnswer.headline).toContain('₹1900');
    expect(profitAnswer.spokenText).toContain('1900 रुपये');

    const eod = await fetchEndOfDaySummary('shop-1', CUSTOMERS);
    // 8400 sales, 1200 udhaar (700 + 500), 1900 profit
    expect(eod.spokenText).toContain('8400 रुपये की बिक्री');
    expect(eod.spokenText).toContain('1200 रुपये उधार बाकी');
    expect(eod.spokenText).toContain('1900 रुपये मुनाफा');
  });

  it('answers customer_balance for single and ambiguous matches', async () => {
    const single = await executeVoiceQuery(
      'shop-1',
      makeQuery('customer_balance', 'Ramesh Kumar'),
      ITEMS,
      CUSTOMERS,
    );
    expect(single.headline).toBe('Ramesh Kumar: ₹700 बाकी');

    const multi = await executeVoiceQuery(
      'shop-1',
      makeQuery('customer_balance', 'Ramesh'),
      ITEMS,
      CUSTOMERS,
    );
    expect(multi.rows).toHaveLength(2);
    expect(multi.spokenText).toContain('Ramesh Kumar');
    expect(multi.spokenText).toContain('Ramesh Gupta');
  });

  it('answers weekly expenses query from ledger_entries', async () => {
    mockFrom.mockImplementation(() => ({
      select: () => ({
        eq: () => ({
          eq: () => ({
            gte: async () => ({
              data: [
                { amount: 200, category: 'chai' },
                { amount: 350, category: 'bijli' },
              ],
              error: null,
            }),
          }),
        }),
      }),
    }));

    const res = await executeVoiceQuery(
      'shop-1',
      makeQuery('expenses'),
      ITEMS,
      CUSTOMERS,
    );
    expect(res.headline).toBe('इस हफ्ते का खर्च: ₹550');
    expect(res.rows).toHaveLength(2);
  });
});
