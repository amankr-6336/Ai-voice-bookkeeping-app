import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Customer, ExtractionResult, Item } from '../../types/database';
import {
  buildSaleReadbackText,
  calculateDraftTotal,
  classifyVoiceReply,
  confirmNormalBill,
  createSaleDraftFromExtraction,
  evaluateLineSafetyFlags,
} from './normalModeService';

const mockRpc = vi.fn();

vi.mock('../../lib/supabase', () => ({
  getSupabaseClient: () => ({
    rpc: mockRpc,
  }),
}));

const ITEMS: Item[] = [
  {
    id: 'item-chawal',
    shop_id: 'shop-1',
    name: 'Chawal',
    aliases: ['चावल', 'rice'],
    unit: 'kg',
    cost_price: 40,
    selling_price: 48,
    stock: 5,
    low_stock_threshold: 10,
    created_at: '2026-11-26T00:00:00Z',
  },
];

const CUSTOMERS: Customer[] = [
  {
    id: 'cust-1',
    shop_id: 'shop-1',
    name: 'Ramesh Kumar',
    phone: '+919811112201',
    balance: 200,
    created_at: '2026-11-26T00:00:00Z',
  },
  {
    id: 'cust-2',
    shop_id: 'shop-1',
    name: 'Ramesh Gupta',
    phone: '+919811112202',
    balance: 0,
    created_at: '2026-11-26T00:00:00Z',
  },
];

describe('normalModeService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('classifies Hindi/Hinglish confirmations, cancellations, and corrections accurately', () => {
    expect(classifyVoiceReply('haan')).toBe('confirm');
    expect(classifyVoiceReply('हाँ, ठीक है')).toBe('confirm');
    expect(classifyVoiceReply('theek hai')).toBe('confirm');
    expect(classifyVoiceReply('nahi, teen kilo')).toBe('correction');
    expect(classifyVoiceReply('radd kar do')).toBe('cancel');
  });

  it('flags ambiguous customer matches and builds disambiguation readback', () => {
    const extraction: ExtractionResult = {
      intent: 'sale',
      customer_name: 'Ramesh',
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
      payment_method: 'udhaar',
      query_type: null,
      confidence: 0.6,
      needs_clarification: 'Kaunsa Ramesh?',
    };

    const draft = createSaleDraftFromExtraction(extraction, ITEMS, CUSTOMERS);
    expect(draft.ambiguousCustomers).toHaveLength(2);
    expect(draft.selectedCustomerId).toBeNull();
    expect(calculateDraftTotal(draft.lines)).toBe(96);

    const readback = buildSaleReadbackText(draft, CUSTOMERS);
    expect(readback).toContain('Ramesh Kumar');
    expect(readback).toContain('Ramesh Gupta');
  });

  it('flags price below cost, negative stock, and unusual amounts', () => {
    const extraction: ExtractionResult = {
      intent: 'sale',
      customer_name: null,
      items: [
        {
          name: 'Chawal',
          quantity: 10,
          unit: 'kg',
          price_override: 15,
          cost_price: 40,
          selling_price: 48,
        },
      ],
      amount: 150,
      payment_method: 'cash',
      query_type: null,
      confidence: 0.9,
      needs_clarification: null,
    };

    const draft = createSaleDraftFromExtraction(extraction, ITEMS, CUSTOMERS);
    const flags = evaluateLineSafetyFlags(draft.lines[0]);
    expect(flags.belowCost).toBe(true);
    expect(flags.negativeStock).toBe(true);
    expect(flags.unusualAmount).toBe(true);

    const readback = buildSaleReadbackText(draft, CUSTOMERS);
    expect(readback).toContain('खरीद भाव 40 से कम है');
  });

  it('requires customer for udhaar and executes confirm_bill RPC with idempotency_key', async () => {
    await expect(
      confirmNormalBill({
        shopId: 'shop-1',
        customerId: null,
        paymentMethod: 'udhaar',
        lines: [
          {
            key: '1',
            spokenName: 'Chawal',
            matchedItem: ITEMS[0],
            quantity: 2,
            unit: 'kg',
            unitPrice: 45,
            priceOverridden: true,
          },
        ],
        idempotencyKey: 'idem-1',
      }),
    ).rejects.toThrow(/ग्राहक चुनना ज़रूरी है/);

    mockRpc.mockResolvedValueOnce({
      data: {
        bill_id: 'bill-1',
        total: 90,
        payment_method: 'udhaar',
        warnings: [],
      },
      error: null,
    });

    const result = await confirmNormalBill({
      shopId: 'shop-1',
      customerId: 'cust-1',
      paymentMethod: 'udhaar',
      lines: [
        {
          key: '1',
          spokenName: 'Chawal',
          matchedItem: ITEMS[0],
          quantity: 2,
          unit: 'kg',
          unitPrice: 45,
          priceOverridden: true,
        },
      ],
      idempotencyKey: 'idem-2',
    });

    expect(mockRpc).toHaveBeenCalledWith('confirm_bill', {
      p_shop_id: 'shop-1',
      p_customer_id: 'cust-1',
      p_mode: 'normal',
      p_payment_method: 'udhaar',
      p_items: [
        {
          item_id: 'item-chawal',
          quantity: 2,
          unit_price: 45,
          price_overridden: true,
        },
      ],
      p_idempotency_key: 'idem-2',
    });
    expect(result.bill_id).toBe('bill-1');
  });
});
