import { beforeEach, describe, expect, it, vi } from 'vitest';
import { extractEntryFromTranscript } from './extractService';

const mockInvoke = vi.fn();

vi.mock('../../lib/supabase', () => ({
  getSupabaseClient: () => ({
    functions: {
      invoke: mockInvoke,
    },
  }),
}));

describe('extractService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Object.defineProperty(navigator, 'onLine', {
      configurable: true,
      value: true,
    });
  });

  it('fails fast when offline or given empty transcript', async () => {
    Object.defineProperty(navigator, 'onLine', {
      configurable: true,
      value: false,
    });

    await expect(
      extractEntryFromTranscript({ shopId: 'shop-1', transcript: 'chawal 2 kilo' }),
    ).rejects.toThrow(/offline/i);

    Object.defineProperty(navigator, 'onLine', {
      configurable: true,
      value: true,
    });

    await expect(
      extractEntryFromTranscript({ shopId: 'shop-1', transcript: '   ' }),
    ).rejects.toThrow(/Empty transcript/i);
  });

  it('invokes extract-entry Edge Function with shop_id, transcript, and optional context', async () => {
    mockInvoke.mockResolvedValueOnce({
      data: {
        model: 'claude-sonnet-4-20250514',
        extraction: {
          intent: 'sale',
          customer_name: null,
          items: [
            {
              name: 'Chawal',
              quantity: 2,
              unit: 'kg',
              price_override: null,
              cost_price: 40,
              selling_price: 48,
            },
          ],
          amount: 96,
          payment_method: 'cash',
          query_type: null,
          confidence: 0.93,
          needs_clarification: null,
        },
      },
      error: null,
    });

    const res = await extractEntryFromTranscript({
      shopId: 'shop-1',
      transcript: 'दो किलो चावल नकद',
    });

    expect(mockInvoke).toHaveBeenCalledWith('extract-entry', {
      body: {
        shop_id: 'shop-1',
        transcript: 'दो किलो चावल नकद',
        previous_extraction: null,
      },
    });
    expect(res.extraction.intent).toBe('sale');
    expect(res.extraction.amount).toBe(96);
  });
});
