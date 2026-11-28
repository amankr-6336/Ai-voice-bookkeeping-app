import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Customer, ExtractionResult, Item } from '../../types/database';
import {
  calculatePendingRushSummary,
  computeRushEntryFlags,
  confirmRushEntry,
  isHighConfidenceRushEntry,
  normalizeRushExtraction,
  rejectRushEntry,
  sortRushEntriesForReview,
  type RushStagingEntry,
} from './rushService';

const mockRpc = vi.fn();
const mockUpdateEq2 = vi.fn();
const mockUpdateEq1 = vi.fn(() => ({ eq: mockUpdateEq2 }));
const mockUpdate = vi.fn(() => ({ eq: mockUpdateEq1 }));
const mockDeleteEq2 = vi.fn();
const mockDeleteEq1 = vi.fn(() => ({ eq: mockDeleteEq2 }));
const mockDelete = vi.fn(() => ({ eq: mockDeleteEq1 }));
const mockRemoveStorage = vi.fn();

vi.mock('../../lib/supabase', () => ({
  VOICE_AUDIO_BUCKET: 'voice-audio',
  getSupabaseClient: () => ({
    rpc: mockRpc,
    from: () => ({
      update: mockUpdate,
      delete: mockDelete,
    }),
    storage: {
      from: () => ({
        remove: mockRemoveStorage,
      }),
    },
  }),
}));

const ITEMS: Item[] = [
  {
    id: 'item-chawal',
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
];

const CUSTOMERS: Customer[] = [
  {
    id: 'c1',
    shop_id: 'shop-1',
    name: 'Ramesh Kumar',
    phone: null,
    balance: 0,
    created_at: '2026-11-26T00:00:00Z',
  },
  {
    id: 'c2',
    shop_id: 'shop-1',
    name: 'Ramesh Gupta',
    phone: null,
    balance: 0,
    created_at: '2026-11-26T00:00:00Z',
  },
];

function makeEntry(
  id: string,
  confidence: number | null,
  flags: string[],
  extraction: ExtractionResult | null,
): RushStagingEntry {
  return {
    id,
    shop_id: 'shop-1',
    mode: 'rush',
    audio_path: `shop-1/${id}.webm`,
    recorded_at: '2026-11-26T10:00:00Z',
    transcript: 'चावल 2 किलो',
    parsed_json: extraction,
    confidence,
    flags,
    status: 'pending',
    created_at: '2026-11-26T10:00:00Z',
  };
}

describe('rushService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUpdateEq2.mockResolvedValue({ error: null });
    mockDeleteEq2.mockResolvedValue({ error: null });
    mockRemoveStorage.mockResolvedValue({ error: null });
  });

  it('applies rush defaults (cash, qty >= 1) and flags low-confidence / ambiguous entries', () => {
    const raw: ExtractionResult = {
      intent: 'sale',
      customer_name: 'Ramesh',
      items: [
        {
          name: 'Chawal',
          quantity: 0,
          unit: 'kg',
          price_override: null,
          cost_price: null,
          selling_price: 48,
        },
      ],
      amount: null,
      payment_method: null,
      query_type: null,
      confidence: 0.65,
      needs_clarification: null,
    };

    const normalized = normalizeRushExtraction(raw);
    expect(normalized.payment_method).toBe('cash');
    expect(normalized.items[0].quantity).toBe(1);

    const flags = computeRushEntryFlags(normalized, ITEMS, CUSTOMERS);
    expect(flags).toContain('low_confidence');
  });

  it('sorts review queue by confidence and computes pending verification total separately', () => {
    const high = makeEntry('e-high', 0.94, [], {
      intent: 'sale',
      customer_name: null,
      items: [
        {
          name: 'Chawal',
          quantity: 2,
          unit: 'kg',
          price_override: null,
          cost_price: null,
          selling_price: 48,
        },
      ],
      amount: 96,
      payment_method: 'cash',
      query_type: null,
      confidence: 0.94,
      needs_clarification: null,
    });
    const low = makeEntry('e-low', 0.45, ['unclear_item'], {
      ...high.parsed_json!,
      confidence: 0.45,
    });

    const sorted = sortRushEntriesForReview([high, low]);
    expect(sorted[0].id).toBe('e-low');
    expect(sorted[1].id).toBe('e-high');
    expect(isHighConfidenceRushEntry(high)).toBe(true);
    expect(isHighConfidenceRushEntry(low)).toBe(false);

    const summary = calculatePendingRushSummary([high, low], ITEMS);
    expect(summary.count).toBe(2);
    expect(summary.estimatedSales).toBe(192);
  });

  it('confirms a rush entry via confirm_bill RPC and marks staging_entries confirmed', async () => {
    mockRpc.mockResolvedValueOnce({
      data: {
        bill_id: 'bill-r1',
        total: 96,
        payment_method: 'cash',
        warnings: [],
      },
      error: null,
    });

    const entry = makeEntry('e1', 0.95, [], {
      intent: 'sale',
      customer_name: null,
      items: [
        {
          name: 'Chawal',
          quantity: 2,
          unit: 'kg',
          price_override: null,
          cost_price: null,
          selling_price: 48,
        },
      ],
      amount: 96,
      payment_method: 'cash',
      query_type: null,
      confidence: 0.95,
      needs_clarification: null,
    });

    await confirmRushEntry({
      shopId: 'shop-1',
      entry,
      items: ITEMS,
      customers: CUSTOMERS,
      idempotencyKey: 'idem-rush-1',
    });

    expect(mockRpc).toHaveBeenCalledWith('confirm_bill', {
      p_shop_id: 'shop-1',
      p_customer_id: null,
      p_mode: 'rush',
      p_payment_method: 'cash',
      p_items: [
        {
          item_id: 'item-chawal',
          quantity: 2,
          unit_price: 48,
          price_overridden: false,
        },
      ],
      p_idempotency_key: 'idem-rush-1',
    });
    expect(mockUpdate).toHaveBeenCalledWith({ status: 'confirmed' });
  });

  it('deletes rejected rush entries from staging_entries and removes audio', async () => {
    const entry = makeEntry('e-del', 0.3, ['unclear_item'], null);
    await rejectRushEntry('shop-1', entry);

    expect(mockDelete).toHaveBeenCalledTimes(1);
    expect(mockRemoveStorage).toHaveBeenCalledWith(['shop-1/e-del.webm']);
  });
});
