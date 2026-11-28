import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildUdhaarReadbackText,
  confirmUdhaarGiven,
  confirmUdhaarReceived,
  fetchCustomerLedger,
} from './customerService';

const mockRpc = vi.fn();
const mockOrder = vi.fn();
const mockEq2 = vi.fn(() => ({ order: mockOrder }));
const mockEq1 = vi.fn(() => ({ eq: mockEq2 }));
const mockSelect = vi.fn(() => ({ eq: mockEq1 }));
const mockFrom = vi.fn(() => ({ select: mockSelect }));

vi.mock('../../lib/supabase', () => ({
  getSupabaseClient: () => ({
    rpc: mockRpc,
    from: mockFrom,
  }),
}));

describe('customerService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('computes running balance chronologically across udhaar_given and udhaar_received', async () => {
    mockOrder.mockResolvedValueOnce({
      data: [
        {
          id: 'l1',
          shop_id: 'shop-1',
          customer_id: 'cust-1',
          type: 'udhaar_given',
          amount: 500,
          category: 'udhaar_given',
          bill_id: null,
          idempotency_key: 'k1',
          created_at: '2026-11-26T08:00:00Z',
        },
        {
          id: 'l2',
          shop_id: 'shop-1',
          customer_id: 'cust-1',
          type: 'udhaar_received',
          amount: 200,
          category: 'udhaar_payment',
          bill_id: null,
          idempotency_key: 'k2',
          created_at: '2026-11-26T10:00:00Z',
        },
      ],
      error: null,
    });

    const rows = await fetchCustomerLedger('shop-1', 'cust-1');
    // Reversed for newest-first display, with running balance computed chronologically
    expect(rows[0].id).toBe('l2');
    expect(rows[0].running_balance).toBe(300);
    expect(rows[1].id).toBe('l1');
    expect(rows[1].running_balance).toBe(500);
  });

  it('executes record_udhaar_received and record_udhaar_given RPCs with idempotency keys', async () => {
    mockRpc
      .mockResolvedValueOnce({
        data: {
          ledger_entry_id: 'le-1',
          customer_id: 'cust-1',
          previous_balance: 500,
          new_balance: 200,
        },
        error: null,
      })
      .mockResolvedValueOnce({
        data: {
          ledger_entry_id: 'le-2',
          customer_id: 'cust-1',
          previous_balance: 200,
          new_balance: 700,
        },
        error: null,
      });

    const rec = await confirmUdhaarReceived({
      shopId: 'shop-1',
      customerId: 'cust-1',
      amount: 300,
      idempotencyKey: 'idem-rec',
    });
    expect(mockRpc).toHaveBeenCalledWith('record_udhaar_received', {
      p_shop_id: 'shop-1',
      p_customer_id: 'cust-1',
      p_amount: 300,
      p_idempotency_key: 'idem-rec',
    });
    expect(rec.new_balance).toBe(200);

    const given = await confirmUdhaarGiven({
      shopId: 'shop-1',
      customerId: 'cust-1',
      amount: 500,
      idempotencyKey: 'idem-give',
    });
    expect(mockRpc).toHaveBeenCalledWith('record_udhaar_given', {
      p_shop_id: 'shop-1',
      p_customer_id: 'cust-1',
      p_amount: 500,
      p_category: 'udhaar_given',
      p_idempotency_key: 'idem-give',
    });
    expect(given.new_balance).toBe(700);
  });

  it('builds Hindi read-backs and ambiguity prompts for udhaar', () => {
    expect(
      buildUdhaarReadbackText({
        kind: 'udhaar_received',
        customerName: 'Sharma Ji',
        amount: 300,
      }),
    ).toBe('Sharma Ji ने 300 रुपये दिए, ठीक है?');

    expect(
      buildUdhaarReadbackText({
        kind: 'udhaar_given',
        customerName: 'Ramesh',
        amount: 500,
        ambiguousNames: ['Ramesh Kumar', 'Ramesh Gupta'],
      }),
    ).toContain('Ramesh Kumar या Ramesh Gupta');
  });
});
