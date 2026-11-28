import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Customer, Shop } from '../../types/database';
import { CustomersScreen } from './CustomersScreen';

const mockFetchCustomerLedger = vi.fn();
const mockConfirmUdhaarReceived = vi.fn();
const mockConfirmUdhaarGiven = vi.fn();
const mockCreateShopCustomer = vi.fn();

vi.mock('./customerService', async () => {
  const actual = await vi.importActual<typeof import('./customerService')>(
    './customerService',
  );
  return {
    ...actual,
    fetchCustomerLedger: (...args: unknown[]) => mockFetchCustomerLedger(...args),
    confirmUdhaarReceived: (...args: unknown[]) =>
      mockConfirmUdhaarReceived(...args),
    confirmUdhaarGiven: (...args: unknown[]) => mockConfirmUdhaarGiven(...args),
    createShopCustomer: (...args: unknown[]) => mockCreateShopCustomer(...args),
  };
});

const SHOP: Shop = {
  id: 'shop-1',
  owner_id: 'u1',
  name: 'Sharma Kirana',
  language: 'hi',
  upi_id: 'sharma@upi',
  created_at: '2026-11-26T00:00:00Z',
};

const CUSTOMERS: Customer[] = [
  {
    id: 'cust-1',
    shop_id: 'shop-1',
    name: 'Sharma Ji',
    phone: '+919811112203',
    balance: 450,
    created_at: '2026-11-26T00:00:00Z',
  },
  {
    id: 'cust-2',
    shop_id: 'shop-1',
    name: 'Meena Devi',
    phone: null,
    balance: 0,
    created_at: '2026-11-26T00:00:00Z',
  },
];

describe('CustomersScreen', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('displays total outstanding, WhatsApp UPI reminder link, ledger history, and records payment', async () => {
    const user = userEvent.setup();
    const onRefresh = vi.fn();

    mockFetchCustomerLedger.mockResolvedValue([
      {
        id: 'le-1',
        shop_id: 'shop-1',
        customer_id: 'cust-1',
        type: 'udhaar_given',
        amount: 450,
        category: 'sale',
        bill_id: 'bill-1',
        idempotency_key: 'k1',
        created_at: '2026-11-26T09:00:00Z',
        running_balance: 450,
      },
    ]);

    mockConfirmUdhaarReceived.mockResolvedValueOnce({
      ledger_entry_id: 'le-2',
      customer_id: 'cust-1',
      previous_balance: 450,
      new_balance: 150,
    });

    render(
      <CustomersScreen
        shop={SHOP}
        customers={CUSTOMERS}
        loading={false}
        error={null}
        onRefresh={onRefresh}
      />,
    );

    expect(screen.getAllByText('₹450').length).toBeGreaterThanOrEqual(1);

    // Quick reminder icon rendered only for customer with balance > 0
    const quickReminder = screen.getByRole('link', {
      name: /Sharma Ji को WhatsApp रिमाइंडर/i,
    });
    expect(quickReminder).toHaveAttribute(
      'href',
      expect.stringContaining('https://wa.me/919811112203'),
    );
    expect(
      screen.queryByRole('link', { name: /Meena Devi को WhatsApp रिमाइंडर/i }),
    ).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Sharma Ji/i }));

    expect(await screen.findByText(/लेन-देन इतिहास/i)).toBeInTheDocument();
    expect(await screen.findByText(/बाकी: ₹450/i)).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: /WhatsApp रिमाइंडर भेजें/i }),
    ).toHaveAttribute('href', expect.stringContaining('upi%3A%2F%2Fpay'));

    await user.click(screen.getByRole('button', { name: /पैसे मिले/i }));
    await user.type(screen.getByLabelText(/रकम ₹/i), '300');
    await user.click(screen.getByRole('button', { name: /पक्का करें/i }));

    await waitFor(() => {
      expect(mockConfirmUdhaarReceived).toHaveBeenCalledWith(
        expect.objectContaining({
          shopId: 'shop-1',
          customerId: 'cust-1',
          amount: 300,
        }),
      );
      expect(onRefresh).toHaveBeenCalled();
    });
  });
});
