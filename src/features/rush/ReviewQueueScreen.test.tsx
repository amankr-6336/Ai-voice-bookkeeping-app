import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Item } from '../../types/database';
import { ReviewQueueScreen } from './ReviewQueueScreen';
import type { RushStagingEntry } from './rushService';

const mockConfirmRushEntry = vi.fn();
const mockRejectRushEntry = vi.fn();
const mockGetRushAudioPlayableUrl = vi.fn();

vi.mock('./rushService', async () => {
  const actual = await vi.importActual<typeof import('./rushService')>(
    './rushService',
  );
  return {
    ...actual,
    confirmRushEntry: (...args: unknown[]) => mockConfirmRushEntry(...args),
    rejectRushEntry: (...args: unknown[]) => mockRejectRushEntry(...args),
    getRushAudioPlayableUrl: (...args: unknown[]) =>
      mockGetRushAudioPlayableUrl(...args),
  };
});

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

const HIGH_ENTRY: RushStagingEntry = {
  id: 'rush-high',
  shop_id: 'shop-1',
  mode: 'rush',
  audio_path: 'shop-1/high.webm',
  recorded_at: '2026-11-26T10:00:00Z',
  transcript: 'चावल दो किलो',
  parsed_json: {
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
    confidence: 0.93,
    needs_clarification: null,
  },
  confidence: 0.93,
  flags: [],
  status: 'pending',
  created_at: '2026-11-26T10:00:00Z',
};

const LOW_ENTRY: RushStagingEntry = {
  id: 'rush-low',
  shop_id: 'shop-1',
  mode: 'rush',
  audio_path: 'shop-1/low.webm',
  recorded_at: '2026-11-26T10:01:00Z',
  transcript: 'कुछ सामान पचास रुपये',
  parsed_json: {
    intent: 'sale',
    customer_name: null,
    items: [
      {
        name: 'Unknown',
        quantity: 1,
        unit: 'piece',
        price_override: 50,
        cost_price: null,
        selling_price: null,
      },
    ],
    amount: 50,
    payment_method: 'cash',
    query_type: null,
    confidence: 0.48,
    needs_clarification: 'सामान स्पष्ट नहीं है',
  },
  confidence: 0.48,
  flags: ['low_confidence', 'unclear_item'],
  status: 'pending',
  created_at: '2026-11-26T10:01:00Z',
};

describe('ReviewQueueScreen', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockConfirmRushEntry.mockResolvedValue(undefined);
    mockRejectRushEntry.mockResolvedValue(undefined);
    mockGetRushAudioPlayableUrl.mockResolvedValue('blob:rush-replay');
  });

  it('groups high-confidence cards with Confirm All and supports audio play + reject on low-confidence cards', async () => {
    const user = userEvent.setup();
    const onRefresh = vi.fn();

    render(
      <ReviewQueueScreen
        shopId="shop-1"
        entries={[LOW_ENTRY, HIGH_ENTRY]}
        items={ITEMS}
        customers={[]}
        loading={false}
        error={null}
        onRefresh={onRefresh}
      />,
    );

    // High confidence Confirm All
    await user.click(
      screen.getByRole('button', { name: /सभी पक्के करें \(Confirm All · 1\)/i }),
    );
    await waitFor(() => {
      expect(mockConfirmRushEntry).toHaveBeenCalledWith(
        expect.objectContaining({ entry: HIGH_ENTRY }),
      );
      expect(onRefresh).toHaveBeenCalled();
    });

    // Play audio on low-confidence card
    await user.click(
      screen.getByRole('button', { name: /ऑडियो चलाएं/i }),
    );
    expect(
      await screen.findByLabelText(/Rush entry audio playback/i),
    ).toHaveAttribute('src', 'blob:rush-replay');

    // Reject low-confidence card
    await user.click(screen.getByRole('button', { name: /हटाएं \(Reject\)/i }));
    await waitFor(() => {
      expect(mockRejectRushEntry).toHaveBeenCalledWith('shop-1', LOW_ENTRY);
    });
  });
});
