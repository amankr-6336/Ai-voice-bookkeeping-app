import { getSupabaseClient } from '../../lib/supabase';
import type { Customer, ExtractionResult, Item } from '../../types/database';
import { findMatchingCustomers } from '../customers/customerService';
import { buildStockQueryAnswer } from '../inventory/inventoryService';

export interface QueryBreakdownRow {
  label: string;
  value: string;
}

export interface VoiceQueryAnswer {
  headline: string;
  spokenText: string;
  rows: QueryBreakdownRow[];
}

function getStartOfTodayIso(): string {
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  return start.toISOString();
}

function getStartOfWeekIso(): string {
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - 6);
  return start.toISOString();
}

export async function fetchTodayProfitBreakdown(shopId: string): Promise<{
  salesTotal: number;
  billsCount: number;
  cogsTotal: number;
  expensesTotal: number;
  profit: number;
  topItemName: string | null;
  topItemQty: number;
}> {
  const supabase = getSupabaseClient();
  const since = getStartOfTodayIso();

  const [billsRes, expensesRes] = await Promise.all([
    supabase
      .from('bills')
      .select('id, total')
      .eq('shop_id', shopId)
      .gte('created_at', since),
    supabase
      .from('ledger_entries')
      .select('amount')
      .eq('shop_id', shopId)
      .eq('type', 'expense')
      .gte('created_at', since),
  ]);

  if (billsRes.error) throw billsRes.error;
  if (expensesRes.error) throw expensesRes.error;

  const billRows = (billsRes.data ?? []) as Array<{ id: string; total: number | string }>;
  const billIds = billRows.map((b) => b.id);
  const salesTotal = Number(
    billRows.reduce((sum, b) => sum + Number(b.total), 0).toFixed(2),
  );
  const expensesTotal = Number(
    (expensesRes.data ?? [])
      .reduce((sum, row) => sum + Number((row as { amount: number | string }).amount), 0)
      .toFixed(2),
  );

  let cogsTotal = 0;
  let topItemName: string | null = null;
  let topItemQty = 0;

  if (billIds.length > 0) {
    const { data: saleItems, error: siError } = await supabase
      .from('sale_items')
      .select('item_id, quantity, cost_price_at_sale, items(name)')
      .in('bill_id', billIds);

    if (siError) throw siError;

    const qtyByItem = new Map<string, { name: string; qty: number }>();
    for (const row of (saleItems ?? []) as Array<{
      item_id: string;
      quantity: number | string;
      cost_price_at_sale: number | string;
      items?: { name?: string } | Array<{ name?: string }> | null;
    }>) {
      const qty = Number(row.quantity);
      const cost = Number(row.cost_price_at_sale);
      cogsTotal += qty * cost;

      const joinedName = Array.isArray(row.items)
        ? row.items[0]?.name
        : row.items?.name;
      const itemName = joinedName || row.item_id;
      const prev = qtyByItem.get(row.item_id);
      const nextQty = (prev?.qty ?? 0) + qty;
      qtyByItem.set(row.item_id, { name: itemName, qty: nextQty });
      if (nextQty > topItemQty) {
        topItemQty = nextQty;
        topItemName = itemName;
      }
    }
  }

  cogsTotal = Number(cogsTotal.toFixed(2));
  const profit = Number((salesTotal - cogsTotal - expensesTotal).toFixed(2));

  return {
    salesTotal,
    billsCount: billRows.length,
    cogsTotal,
    expensesTotal,
    profit,
    topItemName,
    topItemQty: Number(topItemQty.toFixed(2)),
  };
}

export async function fetchEndOfDaySummary(
  shopId: string,
  customers: Customer[],
): Promise<VoiceQueryAnswer> {
  const breakdown = await fetchTodayProfitBreakdown(shopId);
  const totalUdhaar = Number(
    customers
      .reduce((sum, c) => sum + Math.max(0, c.balance), 0)
      .toFixed(2),
  );

  const spokenText = `आज ${breakdown.salesTotal} रुपये की बिक्री, ${totalUdhaar} रुपये उधार बाकी, ${breakdown.profit} रुपये मुनाफा।`;

  return {
    headline: 'आज का पूरा हिसाब (End-of-Day Summary)',
    spokenText,
    rows: [
      { label: 'आज की बिक्री', value: `₹${breakdown.salesTotal} (${breakdown.billsCount} बिल)` },
      { label: 'कुल उधार बाकी', value: `₹${totalUdhaar}` },
      { label: 'आज का मुनाफा', value: `₹${breakdown.profit}` },
      ...(breakdown.topItemName
        ? [{ label: 'सबसे ज़्यादा बिका', value: `${breakdown.topItemName} (${breakdown.topItemQty})` }]
        : []),
    ],
  };
}

export async function executeVoiceQuery(
  shopId: string,
  extraction: ExtractionResult,
  items: Item[],
  customers: Customer[],
): Promise<VoiceQueryAnswer> {
  const qType = extraction.query_type;

  if (qType === 'stock_left' || qType === 'low_stock') {
    const stockAnswer = buildStockQueryAnswer(extraction, items);
    return {
      headline: stockAnswer.headline,
      spokenText: stockAnswer.spokenText,
      rows: stockAnswer.matchedItems.map((item) => ({
        label: item.name,
        value: `${item.stock} ${item.unit}`,
      })),
    };
  }

  if (qType === 'customer_balance') {
    if (!extraction.customer_name) {
      const debtors = customers
        .filter((c) => c.balance > 0)
        .sort((a, b) => b.balance - a.balance);
      const total = Number(
        debtors.reduce((sum, c) => sum + c.balance, 0).toFixed(2),
      );
      return {
        headline: `कुल उधार बाकी: ₹${total}`,
        spokenText: `कुल ${debtors.length} ग्राहकों पर ${total} रुपये उधार बाकी है।`,
        rows: debtors.slice(0, 5).map((c) => ({
          label: c.name,
          value: `₹${c.balance}`,
        })),
      };
    }

    const matches = findMatchingCustomers(customers, extraction.customer_name);
    if (matches.length === 0) {
      return {
        headline: `"${extraction.customer_name}" खाता नहीं मिला`,
        spokenText: `${extraction.customer_name} का खाता सूची में नहीं मिला।`,
        rows: [],
      };
    }

    if (matches.length === 1) {
      const cust = matches[0];
      return {
        headline: `${cust.name}: ₹${cust.balance} बाकी`,
        spokenText: `${cust.name} का ${cust.balance} रुपये बाकी है।`,
        rows: [{ label: cust.name, value: `₹${cust.balance}` }],
      };
    }

    return {
      headline: `${matches.length} ग्राहक मिले ("${extraction.customer_name}")`,
      spokenText: matches
        .map((c) => `${c.name} का ${c.balance} रुपये`)
        .join(', ') + ' बाकी है।',
      rows: matches.map((c) => ({
        label: c.name,
        value: `₹${c.balance}`,
      })),
    };
  }

  if (qType === 'expenses') {
    const supabase = getSupabaseClient();
    const { data, error } = await supabase
      .from('ledger_entries')
      .select('amount, category')
      .eq('shop_id', shopId)
      .eq('type', 'expense')
      .gte('created_at', getStartOfWeekIso());

    if (error) throw error;

    const byCategory = new Map<string, number>();
    let total = 0;
    for (const row of (data ?? []) as Array<{ amount: number | string; category: string | null }>) {
      const amt = Number(row.amount);
      total += amt;
      const cat = row.category || 'general';
      byCategory.set(cat, Number(((byCategory.get(cat) ?? 0) + amt).toFixed(2)));
    }
    total = Number(total.toFixed(2));

    return {
      headline: `इस हफ्ते का खर्च: ₹${total}`,
      spokenText: `इस हफ्ते का कुल खर्च ${total} रुपये हुआ है।`,
      rows: Array.from(byCategory.entries()).map(([cat, amt]) => ({
        label: cat,
        value: `₹${amt}`,
      })),
    };
  }

  if (qType === 'profit') {
    const breakdown = await fetchTodayProfitBreakdown(shopId);
    return {
      headline: `आज का मुनाफा: ₹${breakdown.profit}`,
      spokenText: `आज का मुनाफा ${breakdown.profit} रुपये हुआ। बिक्री ${breakdown.salesTotal} रुपये, लागत ${breakdown.cogsTotal} रुपये और खर्च ${breakdown.expensesTotal} रुपये।`,
      rows: [
        { label: 'आज की बिक्री', value: `₹${breakdown.salesTotal}` },
        { label: 'सामान की लागत', value: `₹${breakdown.cogsTotal}` },
        { label: 'आज का खर्च', value: `₹${breakdown.expensesTotal}` },
        { label: 'शुद्ध मुनाफा', value: `₹${breakdown.profit}` },
      ],
    };
  }

  // today_sales (or fallback)
  const breakdown = await fetchTodayProfitBreakdown(shopId);
  return {
    headline: `आज की बिक्री: ₹${breakdown.salesTotal}`,
    spokenText: `आज ${breakdown.salesTotal} रुपये की बिक्री हुई, कुल ${breakdown.billsCount} बिल बने।${
      breakdown.topItemName
        ? ` सबसे ज़्यादा ${breakdown.topItemName} बिका (${breakdown.topItemQty})।`
        : ''
    }`,
    rows: [
      { label: 'आज की बिक्री', value: `₹${breakdown.salesTotal}` },
      { label: 'कुल बिल', value: `${breakdown.billsCount}` },
      ...(breakdown.topItemName
        ? [{ label: 'सबसे ज़्यादा बिका', value: `${breakdown.topItemName} (${breakdown.topItemQty})` }]
        : []),
    ],
  };
}
