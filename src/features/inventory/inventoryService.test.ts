import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ExtractionResult, Item } from '../../types/database';
import {
  buildStockQueryAnswer,
  buildStockReadbackText,
  confirmVoicePurchase,
  createStockDraftFromExtraction,
  findMatchingItem,
  getLowStockItems,
} from './inventoryService';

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

const SAMPLE_ITEMS: Item[] = [
  {
    id: 'item-chawal',
    shop_id: 'shop-1',
    name: 'Chawal',
    aliases: ['चावल', 'rice'],
    unit: 'kg',
    cost_price: 40,
    selling_price: 48,
    stock: 50,
    low_stock_threshold: 10,
    created_at: '2026-11-26T00:00:00Z',
  },
  {
    id: 'item-doodh',
    shop_id: 'shop-1',
    name: 'Doodh',
    aliases: ['दूध', 'milk'],
    unit: 'litre',
    cost_price: 52,
    selling_price: 60,
    stock: 4,
    low_stock_threshold: 5,
    created_at: '2026-11-26T00:00:00Z',
  },
];

describe('inventoryService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('matches items by canonical name or Hindi/English alias and detects low stock', () => {
    expect(findMatchingItem(SAMPLE_ITEMS, 'चावल')?.id).toBe('item-chawal');
    expect(findMatchingItem(SAMPLE_ITEMS, 'milk')?.id).toBe('item-doodh');
    expect(findMatchingItem(SAMPLE_ITEMS, 'Kaju')).toBeNull();

    const low = getLowStockItems(SAMPLE_ITEMS);
    expect(low.map((i) => i.name)).toEqual(['Doodh']);
  });

  it('builds draft and Hindi read-back text for add_stock extraction', () => {
    const extraction: ExtractionResult = {
      intent: 'add_stock',
      customer_name: null,
      items: [
        {
          name: 'rice',
          quantity: 50,
          unit: 'kg',
          price_override: null,
          cost_price: 42,
          selling_price: 48,
        },
      ],
      amount: null,
      payment_method: null,
      query_type: null,
      confidence: 0.94,
      needs_clarification: null,
    };

    const draft = createStockDraftFromExtraction(extraction, SAMPLE_ITEMS);
    expect(draft?.matchedItem?.id).toBe('item-chawal');
    expect(draft?.costPrice).toBe(42);

    const readback = buildStockReadbackText(draft!);
    expect(readback).toContain('Chawal, 50 kg');
    expect(readback).toContain('खरीद भाव 40 से बदलकर 42 रुपये है');
  });

  it('answers stock_left and low_stock queries accurately', () => {
    const stockLeftQuery: ExtractionResult = {
      intent: 'query',
      customer_name: null,
      items: [
        {
          name: 'Chawal',
          quantity: 1,
          unit: 'kg',
          price_override: null,
          cost_price: null,
          selling_price: null,
        },
      ],
      amount: null,
      payment_method: null,
      query_type: 'stock_left',
      confidence: 0.95,
      needs_clarification: null,
    };

    const leftAnswer = buildStockQueryAnswer(stockLeftQuery, SAMPLE_ITEMS);
    expect(leftAnswer.headline).toContain('50 kg');

    const lowStockQuery: ExtractionResult = {
      ...stockLeftQuery,
      items: [],
      query_type: 'low_stock',
    };
    const lowAnswer = buildStockQueryAnswer(lowStockQuery, SAMPLE_ITEMS);
    expect(lowAnswer.headline).toContain('1 सामान कम स्टॉक में हैं');
    expect(lowAnswer.spokenText).toContain('Doodh');
  });

  it('calls confirm_purchase RPC directly for existing items', async () => {
    mockRpc.mockResolvedValueOnce({
      data: {
        purchase_id: 'pur-1',
        item_id: 'item-chawal',
        new_stock: 100,
        previous_cost_price: 40,
        new_cost_price: 42,
        cost_price_changed: true,
        cost_price_updated: true,
      },
      error: null,
    });

    const outcome = await confirmVoicePurchase({
      shopId: 'shop-1',
      matchedItem: SAMPLE_ITEMS[0],
      name: 'Chawal',
      unit: 'kg',
      quantity: 50,
      costPrice: 42,
      sellingPrice: 48,
      updateCostPrice: true,
      idempotencyKey: 'idem-1',
    });

    expect(mockFrom).not.toHaveBeenCalled();
    expect(mockRpc).toHaveBeenCalledWith('confirm_purchase', {
      p_shop_id: 'shop-1',
      p_item_id: 'item-chawal',
      p_quantity: 50,
      p_cost_price: 42,
      p_idempotency_key: 'idem-1',
      p_update_cost_price: true,
      p_selling_price: 48,
    });
    expect(outcome.createdNewItem).toBe(false);
    expect(outcome.result.new_stock).toBe(100);
  });

  it('creates new item with stock 0 then executes confirm_purchase atomically', async () => {
    mockSingle.mockResolvedValueOnce({
      data: {
        id: 'item-rajma',
        shop_id: 'shop-1',
        name: 'Rajma',
        aliases: [],
        unit: 'kg',
        cost_price: 90,
        selling_price: 110,
        stock: 0,
        low_stock_threshold: 5,
        created_at: '2026-11-26T00:00:00Z',
      },
      error: null,
    });
    mockRpc.mockResolvedValueOnce({
      data: {
        purchase_id: 'pur-2',
        item_id: 'item-rajma',
        new_stock: 20,
        previous_cost_price: 90,
        new_cost_price: 90,
        cost_price_changed: false,
        cost_price_updated: false,
      },
      error: null,
    });

    const outcome = await confirmVoicePurchase({
      shopId: 'shop-1',
      matchedItem: null,
      name: 'Rajma',
      unit: 'kg',
      quantity: 20,
      costPrice: 90,
      sellingPrice: 110,
      updateCostPrice: false,
      idempotencyKey: 'idem-2',
    });

    expect(mockFrom).toHaveBeenCalledWith('items');
    expect(mockRpc).toHaveBeenCalledWith(
      'confirm_purchase',
      expect.objectContaining({
        p_item_id: 'item-rajma',
        p_quantity: 20,
        p_cost_price: 90,
        p_idempotency_key: 'idem-2',
      }),
    );
    expect(outcome.createdNewItem).toBe(true);
    expect(outcome.item.stock).toBe(20);
  });
});
