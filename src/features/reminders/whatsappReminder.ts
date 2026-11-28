import type { Customer, Shop } from '../../types/database';

export function normalizeWhatsAppPhone(phone: string | null | undefined): string | null {
  if (!phone) return null;
  const digits = phone.replace(/\D/g, '');
  if (!digits) return null;
  if (digits.length === 10) {
    return `91${digits}`;
  }
  return digits;
}

export function buildUpiDeepLink(input: {
  upiId: string | null | undefined;
  shopName: string;
  amount: number;
  note?: string;
}): string | null {
  const pa = input.upiId?.trim();
  if (!pa || !Number.isFinite(input.amount) || input.amount <= 0) {
    return null;
  }

  const params = new URLSearchParams({
    pa,
    pn: input.shopName.trim() || 'Shop',
    am: input.amount.toFixed(2),
    cu: 'INR',
  });

  if (input.note?.trim()) {
    params.set('tn', input.note.trim());
  }

  return `upi://pay?${params.toString()}`;
}

export function buildWhatsAppReminderMessage(input: {
  customerName: string;
  shopName: string;
  confirmedBalance: number;
  upiLink: string | null;
}): string {
  const lines = [
    `नमस्ते ${input.customerName} जी,`,
    `${input.shopName} में आपका ₹${input.confirmedBalance.toFixed(2)} उधार बाकी है। कृपया सुविधा अनुसार भुगतान करें।`,
  ];

  if (input.upiLink) {
    lines.push('', `UPI से भुगतान करें: ${input.upiLink}`);
  }

  lines.push('', 'धन्यवाद!');
  return lines.join('\n');
}

export function buildWhatsAppReminderUrl(input: {
  customer: Customer;
  shop: Shop;
}): string | null {
  // Never send reminders unless there is a positive confirmed balance
  if (!Number.isFinite(input.customer.balance) || input.customer.balance <= 0) {
    return null;
  }

  const upiLink = buildUpiDeepLink({
    upiId: input.shop.upi_id,
    shopName: input.shop.name,
    amount: input.customer.balance,
    note: `${input.shop.name} Udhaar`,
  });

  const message = buildWhatsAppReminderMessage({
    customerName: input.customer.name,
    shopName: input.shop.name,
    confirmedBalance: input.customer.balance,
    upiLink,
  });

  const phone = normalizeWhatsAppPhone(input.customer.phone);
  const base = phone ? `https://wa.me/${phone}` : 'https://wa.me/';
  return `${base}?text=${encodeURIComponent(message)}`;
}
