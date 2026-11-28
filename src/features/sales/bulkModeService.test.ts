import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ExtractionResult, Item } from '../../types/database';
import {
  appendExtractionToBulkLines,
  calculateConfirmedBulkTotal,
  confirmBulkBill,
  hasBulkLineProblems,
  isBulkFinishPhrase,
  saveBulkDraftToStaging,
} from './bulkModeService';

const mockRpc = vi.fn();
const mockSingle = vi.fn();
const mockSelect = vi.fn(() => ({ single: mockSingle }));
const mockInsert = vi.fn(() => ({ select: mockSelect }));
const mockFrom = vi.fn(() => ({ insert: mockInsert }));

vi.mock('../../lib/supabase', () => ({
  getSupabaseClient: () => ({
    rpc: mockRpc,
    from: mockFrom,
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
  {
    id: 'item-tel',
    shop_id: 'shop-1',
    name: 'Tel',
    aliases: ['तेल'],
    unit: 'litre',
    cost_price: 125,
    selling_price: 145,
    stock: 20,
    low_stock_threshold: 5,
    created_at: '2026-11-26T00:00:00Z',
  },
];

describe('bulkModeService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('detects Hindi and English finish phrases ("bas", "बस", "ho gaya", "finish")', () => {
    expect(isBulkFinishPhrase('bas')).toBe(true);
    expect(isBulkFinishPhrase('बस हो गया')).toBe(true);
    expect(isBulkFinishPhrase('finish')).toBe(true);
    expect(isBulkFinishPhrase('chawal 2 kilo')).toBe(false);
  });

  it('appends items unconfirmed and highlights problem lines (belowCost, unmatchedItem)', () => {
    const extraction: ExtractionResult = {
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
        {
          name: 'Tel',
          quantity: 1,
          unit: 'litre',
          price_override: 100, // below cost 125!
          cost_price: null,
          selling_price: 145,
        },
        {
          name: 'UnknownMasala',
          quantity: 1,
          unit: 'packet',
          price_override: null,
          cost_price: null,
          selling_price: 20,
        },
      ],
      amount: null,
      payment_method: 'cash',
      query_type: null,
      confidence: 0.9,
      needs_clarification: null,
    };

    const lines = appendExtractionToBulkLines([], extraction, ITEMS);
    expect(lines).toHaveLength(3);
    expect(lines.every((l) => l.confirmed === false)).toBe(true);
    expect(hasBulkLineProblems(lines[0])).toBe(false);
    expect(hasBulkLineProblems(lines[1])).toBe(true);
    expect(hasBulkLineProblems(lines[2])).toBe(true);
  });

  it('saves unfinished bulk bills as drafts in staging_entries', async () => {
    mockSingle.mockResolvedValueOnce({ data: { id: 'stg-1' }, error: null });

    const lines = appendExtractionToBulkLines(
      [],
      {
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
        confidence: 0.92,
        needs_clarification: null,
      },
      ITEMS,
    );

    const id = await saveBulkDraftToStaging({
      shopId: 'shop-1',
      stagingId: null,
      lines,
      paymentMethod: 'cash',
      customerId: null,
      lastTranscript: 'chawal 2 kilo',
    });

    expect(id).toBe('stg-1');
    expect(mockFrom).toHaveBeenCalledWith('staging_entries');
    expect(mockInsert).toHaveBeenCalledWith(
      expect.objectContaining({
        shop_id: 'shop-1',
        mode: 'bulk',
        status: 'pending',
      }),
    );
  });

  it('submits ONLY confirmed lines to confirm_bill with mode bulk', async () => {
    mockRpc.mockResolvedValueOnce({
      data: {
        bill_id: 'bill-bulk-1',
        total: 96,
        payment_method: 'cash',
        warnings: [],
      },
      error: null,
    });

    const lines = [
      {
        key: 'l1',
        spokenName: 'Chawal',
        matchedItem: ITEMS[0],
        quantity: 2,
        unit: 'kg',
        unitPrice: 48,
        priceOverridden: false,
        confirmed: true,
        lowConfidence: false,
      },
      {
        key: 'l2',
        spokenName: 'Tel',
        matchedItem: ITEMS[1],
        quantity: 1,
        unit: 'litre',
        unitPrice: 145,
        priceOverridden: false,
        confirmed: false, // unconfirmed must NOT be billed!
        lowConfidence: false,
      },
    ];

    expect(calculateConfirmedBulkTotal(lines)).toBe(96);

    const res = await confirmBulkBill({
      shopId: 'shop-1',
      customerId: null,
      paymentMethod: 'cash',
      lines,
      idempotencyKey: 'idem-bulk-1',
    });

    expect(mockRpc).toHaveBeenCalledWith('confirm_bill', {
      p_shop_id: 'shop-1',
      p_customer_id: null,
      p_mode: 'bulk',
      p_payment_method: 'cash',
      p_items: [
        {
          item_id: 'item-chawal',
          quantity: 2,
          unit_price: 48,
          price_overridden: false,
        },
      ],
      p_idempotency_key: 'idem-bulk-1',
    });
    expect(res.total).toBe(96);
  });
});
