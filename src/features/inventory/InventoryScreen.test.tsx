import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { Item } from '../../types/database';
import { InventoryScreen } from './InventoryScreen';

const ITEMS: Item[] = [
  {
    id: 'item-1',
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
    id: 'item-2',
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

describe('InventoryScreen', () => {
  it('shows low-stock alert banner, filters items, and opens restock form', async () => {
    const user = userEvent.setup();
    render(
      <InventoryScreen
        shopId="shop-1"
        items={ITEMS}
        loading={false}
        error={null}
        onRefresh={vi.fn()}
      />,
    );

    expect(screen.getByText(/कम स्टॉक अलर्ट \(1 सामान\)/i)).toBeInTheDocument();
    expect(screen.getByText('Chawal')).toBeInTheDocument();
    expect(screen.getByText('Doodh')).toBeInTheDocument();

    await user.type(screen.getByLabelText(/सामान खोजें/i), 'दूध');
    expect(screen.queryByText('Chawal')).not.toBeInTheDocument();
    expect(screen.getByText('Doodh')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /स्टॉक जोड़ें/i }));
    expect(
      screen.getByRole('heading', { name: /स्टॉक खरीद की पुष्टि/i }),
    ).toBeInTheDocument();
  });
});
