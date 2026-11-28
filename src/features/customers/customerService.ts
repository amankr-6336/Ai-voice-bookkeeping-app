import { getSupabaseClient } from '../../lib/supabase';
import type {
  Customer,
  LedgerEntry,
  RecordUdhaarReceivedResult,
} from '../../types/database';

export interface CustomerLedgerRow extends LedgerEntry {
  running_balance: number;
}

export async function fetchShopCustomers(shopId: string): Promise<Customer[]> {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase
    .from('customers')
    .select('id, shop_id, name, phone, balance, created_at')
    .eq('shop_id', shopId)
    .order('name', { ascending: true });

  if (error) throw error;
  return (data ?? []).map((row) => ({
    ...(row as Customer),
    balance: Number(row.balance),
  }));
}

export function findMatchingCustomers(
  customers: Customer[],
  spokenName: string | null,
): Customer[] {
  if (!spokenName || !spokenName.trim()) return [];
  const query = spokenName.trim().toLowerCase();

  const exact = customers.filter(
    (customer) => customer.name.trim().toLowerCase() === query,
  );
  if (exact.length === 1) return exact;

  return customers.filter((customer) => {
    const full = customer.name.trim().toLowerCase();
    const parts = full.split(/\s+/);
    return full.includes(query) || parts.some((part) => part === query);
  });
}

export async function createShopCustomer(
  shopId: string,
  name: string,
  phone?: string | null,
): Promise<Customer> {
  const cleanName = name.trim();
  if (!cleanName) {
    throw new Error('ग्राहक का नाम ज़रूरी है (Customer name is required)');
  }

  const supabase = getSupabaseClient();
  const { data, error } = await supabase
    .from('customers')
    .insert({
      shop_id: shopId,
      name: cleanName,
      phone: phone?.trim() || null,
      balance: 0,
    })
    .select('id, shop_id, name, phone, balance, created_at')
    .single();

  if (error) throw error;
  return {
    ...(data as Customer),
    balance: Number(data.balance),
  };
}

export async function fetchCustomerLedger(
  shopId: string,
  customerId: string,
): Promise<CustomerLedgerRow[]> {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase
    .from('ledger_entries')
    .select('id, shop_id, customer_id, type, amount, category, bill_id, idempotency_key, created_at')
    .eq('shop_id', shopId)
    .eq('customer_id', customerId)
    .order('created_at', { ascending: true });

  if (error) throw error;

  let running = 0;
  const chronological = (data ?? []).map((row) => {
    const amount = Number(row.amount);
    if (row.type === 'udhaar_given') {
      running = Number((running + amount).toFixed(2));
    } else if (row.type === 'udhaar_received') {
      running = Number((running - amount).toFixed(2));
    }
    return {
      ...(row as LedgerEntry),
      amount,
      running_balance: running,
    };
  });

  return chronological.reverse();
}

export async function confirmUdhaarReceived(input: {
  shopId: string;
  customerId: string;
  amount: number;
  idempotencyKey: string;
}): Promise<RecordUdhaarReceivedResult> {
  if (!Number.isFinite(input.amount) || input.amount <= 0) {
    throw new Error('जमा रकम शून्य से अधिक होनी चाहिए');
  }

  const supabase = getSupabaseClient();
  const { data, error } = await supabase.rpc('record_udhaar_received', {
    p_shop_id: input.shopId,
    p_customer_id: input.customerId,
    p_amount: input.amount,
    p_idempotency_key: input.idempotencyKey,
  });

  if (error) {
    throw new Error(`उधार जमा सेव नहीं हुआ: ${error.message}`);
  }

  return data as RecordUdhaarReceivedResult;
}

export async function confirmUdhaarGiven(input: {
  shopId: string;
  customerId: string;
  amount: number;
  category?: string;
  idempotencyKey: string;
}): Promise<RecordUdhaarReceivedResult> {
  if (!Number.isFinite(input.amount) || input.amount <= 0) {
    throw new Error('उधार रकम शून्य से अधिक होनी चाहिए');
  }

  const supabase = getSupabaseClient();
  const { data, error } = await supabase.rpc('record_udhaar_given', {
    p_shop_id: input.shopId,
    p_customer_id: input.customerId,
    p_amount: input.amount,
    p_category: input.category ?? 'udhaar_given',
    p_idempotency_key: input.idempotencyKey,
  });

  if (error) {
    throw new Error(`उधार दर्ज नहीं हुआ: ${error.message}`);
  }

  return data as RecordUdhaarReceivedResult;
}

export function buildUdhaarReadbackText(input: {
  kind: 'udhaar_received' | 'udhaar_given';
  customerName: string | null;
  amount: number;
  ambiguousNames?: string[];
}): string {
  if (input.ambiguousNames && input.ambiguousNames.length > 1) {
    return `कौन सा ग्राहक चुनें: ${input.ambiguousNames.join(' या ')}?`;
  }

  const who = input.customerName || 'ग्राहक';
  if (input.kind === 'udhaar_received') {
    return `${who} ने ${input.amount} रुपये दिए, ठीक है?`;
  }
  return `${who} को ${input.amount} रुपये का उधार दिया, ठीक है?`;
}
