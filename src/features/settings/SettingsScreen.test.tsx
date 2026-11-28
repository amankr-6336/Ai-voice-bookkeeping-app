import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Item, Shop } from '../../types/database';
import { SettingsScreen } from './SettingsScreen';

const mockShopSingle = vi.fn();
const mockItemEq2 = vi.fn();

vi.mock('../../lib/supabase', () => ({
  getSupabaseClient: () => ({
    from: (table: string) => ({
      update: () => {
        if (table === 'shops') {
          return {
            eq: () => ({
              select: () => ({
                single: mockShopSingle,
              }),
            }),
          };
        }
        return {
          eq: () => ({
            eq: mockItemEq2,
          }),
        };
      },
    }),
  }),
}));

const SHOP: Shop = {
  id: 'shop-1',
  owner_id: 'u1',
  name: 'Sharma Kirana',
  language: 'hi',
  upi_id: '',
  created_at: '2026-11-26T00:00:00Z',
};

const ITEMS: Item[] = [
  {
    id: 'i1',
    shop_id: 'shop-1',
    name: 'Chawal',
    aliases: [],
    unit: 'kg',
    cost_price: 40,
    selling_price: 48,
    stock: 50,
    low_stock_threshold: 10,
    created_at: '2026-11-26T00:00:00Z',
  },
];

describe('SettingsScreen', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('updates shop UPI ID and item low-stock threshold', async () => {
    const user = userEvent.setup();
    const onShopUpdated = vi.fn();
    const onItemsUpdated = vi.fn();

    mockShopSingle.mockResolvedValueOnce({
      data: { ...SHOP, upi_id: 'sharma@okaxis' },
      error: null,
    });
    mockItemEq2.mockResolvedValueOnce({ error: null });

    render(
      <SettingsScreen
        shop={SHOP}
        items={ITEMS}
        onShopUpdated={onShopUpdated}
        onItemsUpdated={onItemsUpdated}
      />,
    );

    await user.type(screen.getByLabelText(/UPI ID/i), 'sharma@okaxis');
    await user.click(screen.getByRole('button', { name: /सेटिंग्स सेव करें/i }));

    await waitFor(() => {
      expect(onShopUpdated).toHaveBeenCalledWith(
        expect.objectContaining({ upi_id: 'sharma@okaxis' }),
      );
    });

    const thresholdInput = screen.getByLabelText(/Chawal threshold/i);
    await user.clear(thresholdInput);
    await user.type(thresholdInput, '15');
    await user.click(screen.getByRole('button', { name: 'सेव' }));

    await waitFor(() => {
      expect(onItemsUpdated).toHaveBeenCalledTimes(1);
    });
  });
});
