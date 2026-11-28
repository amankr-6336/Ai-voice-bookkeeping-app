import { describe, expect, it } from 'vitest';
import type { Customer, Shop } from '../../types/database';
import {
  buildUpiDeepLink,
  buildWhatsAppReminderUrl,
  normalizeWhatsAppPhone,
} from './whatsappReminder';

const SHOP: Shop = {
  id: 'shop-1',
  owner_id: 'u1',
  name: 'Sharma Kirana Store',
  language: 'hi',
  upi_id: 'sharmakirana@upi',
  created_at: '2026-11-26T00:00:00Z',
};

const CUSTOMER: Customer = {
  id: 'c1',
  shop_id: 'shop-1',
  name: 'Ramesh Kumar',
  phone: '9876543210',
  balance: 450,
  created_at: '2026-11-26T00:00:00Z',
};

describe('whatsappReminder', () => {
  it('normalizes Indian phone numbers for wa.me links', () => {
    expect(normalizeWhatsAppPhone('9876543210')).toBe('919876543210');
    expect(normalizeWhatsAppPhone('+91 98765-43210')).toBe('919876543210');
    expect(normalizeWhatsAppPhone(null)).toBeNull();
  });

  it('builds valid UPI deep links when shop upi_id is configured', () => {
    const link = buildUpiDeepLink({
      upiId: 'sharmakirana@upi',
      shopName: 'Sharma Kirana Store',
      amount: 450,
      note: 'Udhaar Payment',
    });

    expect(link).toContain('upi://pay?');
    expect(link).toContain('pa=sharmakirana%40upi');
    expect(link).toContain('am=450.00');
    expect(link).toContain('cu=INR');

    expect(
      buildUpiDeepLink({ upiId: '  ', shopName: 'Shop', amount: 100 }),
    ).toBeNull();
  });

  it('builds wa.me click-to-chat URL with polite Hindi message and embedded UPI deep link', () => {
    const url = buildWhatsAppReminderUrl({ customer: CUSTOMER, shop: SHOP });
    expect(url).toMatch(/^https:\/\/wa\.me\/919876543210\?text=/);

    const decoded = decodeURIComponent(url!.split('?text=')[1]);
    expect(decoded).toContain('नमस्ते Ramesh Kumar जी');
    expect(decoded).toContain('₹450.00');
    expect(decoded).toContain('upi://pay?');
    expect(decoded).toContain('am=450.00');
  });

  it('returns null when customer confirmed balance is zero or negative', () => {
    expect(
      buildWhatsAppReminderUrl({
        customer: { ...CUSTOMER, balance: 0 },
        shop: SHOP,
      }),
    ).toBeNull();
  });
});
