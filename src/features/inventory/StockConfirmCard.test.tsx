import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Item } from '../../types/database';
import { StockConfirmCard } from './StockConfirmCard';

const mockConfirmVoicePurchase = vi.fn();
const mockSpeakHindi = vi.fn();

vi.mock('./inventoryService', async () => {
  const actual = await vi.importActual<typeof import('./inventoryService')>(
    './inventoryService',
  );
  return {
    ...actual,
    confirmVoicePurchase: (...args: unknown[]) => mockConfirmVoicePurchase(...args),
  };
});

vi.mock('../../lib/speech', () => ({
  speakHindi: (...args: unknown[]) => mockSpeakHindi(...args),
}));

const EXISTING_CHAWAL: Item = {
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
};

describe('StockConfirmCard', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('asks owner before updating changed cost_price and confirms purchase with idempotency key', async () => {
    const user = userEvent.setup();
    const onConfirmed = vi.fn();
    mockConfirmVoicePurchase.mockResolvedValueOnce({
      result: {
        purchase_id: 'pur-1',
        item_id: 'item-chawal',
        new_stock: 100,
        previous_cost_price: 40,
        new_cost_price: 44,
        cost_price_changed: true,
        cost_price_updated: true,
      },
      item: { ...EXISTING_CHAWAL, stock: 100, cost_price: 44 },
      createdNewItem: false,
    });

    render(
      <StockConfirmCard
        shopId="shop-1"
        draft={{
          name: 'Chawal',
          quantity: 50,
          unit: 'kg',
          costPrice: 44,
          sellingPrice: 48,
          matchedItem: EXISTING_CHAWAL,
        }}
        onConfirmed={onConfirmed}
        onCancel={vi.fn()}
      />,
    );

    const checkbox = screen.getByRole('checkbox');
    expect(checkbox).not.toBeChecked();
    await user.click(checkbox);
    expect(checkbox).toBeChecked();

    await user.click(screen.getByRole('button', { name: /हिंदी में सुनें/i }));
    expect(mockSpeakHindi).toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: /पक्का करें/i }));

    await waitFor(() => {
      expect(mockConfirmVoicePurchase).toHaveBeenCalledWith(
        expect.objectContaining({
          shopId: 'shop-1',
          quantity: 50,
          costPrice: 44,
          updateCostPrice: true,
          idempotencyKey: expect.any(String),
        }),
      );
    });

    expect(onConfirmed).toHaveBeenCalledTimes(1);
  });
});
