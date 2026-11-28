import { getSupabaseClient } from '../../lib/supabase';
import type { Customer, Item } from '../../types/database';
import { getLowStockItems } from '../inventory/inventoryService';
import {
  calculatePendingRushSummary,
  type RushStagingEntry,
} from '../rush/rushService';

export interface DailySalesPoint {
  dateKey: string;
  label: string;
  sales: number;
  billsCount: number;
}

export interface TopProfitItemRow {
  itemId: string;
  itemName: string;
  unit: string;
  unitsSold: number;
  revenue: number;
  cogs: number;
  profit: number;
  marginPct: number;
}

export interface CatalogItemMarginRow {
  itemId: string;
  name: string;
  unit: string;
  costPrice: number;
  sellingPrice: number;
  marginPerUnit: number;
  marginPct: number;
}

export interface DashboardMetrics {
  todaySales: number;
  todayBillsCount: number;
  todayExpenses: number;
  todayCogs: number;
  todayProfit: number;
  udhaarOutstanding: number;
  pendingVerificationAmount: number;
  pendingVerificationCount: number;
  lowStockCount: number;
  salesLast7Days: DailySalesPoint[];
  topItemsByProfit: TopProfitItemRow[];
  itemMargins: CatalogItemMarginRow[];
}

function toLocalDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function buildLast7DaysWindow(now = new Date()): DailySalesPoint[] {
  const points: DailySalesPoint[] = [];
  for (let offset = 6; offset >= 0; offset -= 1) {
    const dt = new Date(now);
    dt.setHours(0, 0, 0, 0);
    dt.setDate(dt.getDate() - offset);
    points.push({
      dateKey: toLocalDateKey(dt),
      label: dt.toLocaleDateString('hi-IN', { weekday: 'short' }),
      sales: 0,
      billsCount: 0,
    });
  }
  return points;
}

export function computeCatalogMargins(items: Item[]): CatalogItemMarginRow[] {
  return items
    .map((item) => {
      const marginPerUnit = Number(
        (item.selling_price - item.cost_price).toFixed(2),
      );
      const marginPct =
        item.selling_price > 0
          ? Number(((marginPerUnit / item.selling_price) * 100).toFixed(1))
          : 0;
      return {
        itemId: item.id,
        name: item.name,
        unit: item.unit,
        costPrice: item.cost_price,
        sellingPrice: item.selling_price,
        marginPerUnit,
        marginPct,
      };
    })
    .sort((a, b) => b.marginPct - a.marginPct || b.marginPerUnit - a.marginPerUnit);
}

export async function fetchDashboardMetrics(input: {
  shopId: string;
  items: Item[];
  customers: Customer[];
  pendingRushEntries: RushStagingEntry[];
  now?: Date;
}): Promise<DashboardMetrics> {
  const now = input.now ?? new Date();
  const startOfToday = new Date(now);
  startOfToday.setHours(0, 0, 0, 0);
  const todayKey = toLocalDateKey(startOfToday);

  const start7Days = new Date(startOfToday);
  start7Days.setDate(start7Days.getDate() - 6);
  const sinceIso = start7Days.toISOString();

  const supabase = getSupabaseClient();
  const [billsRes, expensesRes] = await Promise.all([
    supabase
      .from('bills')
      .select('id, total, created_at')
      .eq('shop_id', input.shopId)
      .gte('created_at', sinceIso),
    supabase
      .from('ledger_entries')
      .select('amount, created_at')
      .eq('shop_id', input.shopId)
      .eq('type', 'expense')
      .gte('created_at', sinceIso),
  ]);

  if (billsRes.error) throw new Error(`बिक्री डेटा लोड नहीं हुआ: ${billsRes.error.message}`);
  if (expensesRes.error) throw new Error(`खर्च डेटा लोड नहीं हुआ: ${expensesRes.error.message}`);

  const billRows = (billsRes.data ?? []) as Array<{
    id: string;
    total: number | string;
    created_at: string;
  }>;
  const expenseRows = (expensesRes.data ?? []) as Array<{
    amount: number | string;
    created_at: string;
  }>;

  const salesLast7Days = buildLast7DaysWindow(now);
  const dayMap = new Map<string, DailySalesPoint>();
  for (const point of salesLast7Days) {
    dayMap.set(point.dateKey, point);
  }

  const todayBillIds = new Set<string>();
  let todaySales = 0;
  let todayBillsCount = 0;

  for (const bill of billRows) {
    const billDateKey = toLocalDateKey(new Date(bill.created_at));
    const total = Number(bill.total);
    const bucket = dayMap.get(billDateKey);
    if (bucket) {
      bucket.sales = Number((bucket.sales + total).toFixed(2));
      bucket.billsCount += 1;
    }
    if (billDateKey === todayKey) {
      todayBillIds.add(bill.id);
      todaySales += total;
      todayBillsCount += 1;
    }
  }
  todaySales = Number(todaySales.toFixed(2));

  let todayExpenses = 0;
  for (const exp of expenseRows) {
    if (toLocalDateKey(new Date(exp.created_at)) === todayKey) {
      todayExpenses += Number(exp.amount);
    }
  }
  todayExpenses = Number(todayExpenses.toFixed(2));

  let todayCogs = 0;
  const profitMap = new Map<string, TopProfitItemRow>();

  if (billRows.length > 0) {
    const { data: saleItems, error: siError } = await supabase
      .from('sale_items')
      .select('bill_id, item_id, quantity, unit_price, cost_price_at_sale, items(name, unit)')
      .in(
        'bill_id',
        billRows.map((b) => b.id),
      );

    if (siError) throw new Error(`आइटम मुनाफा लोड नहीं हुआ: ${siError.message}`);

    for (const row of (saleItems ?? []) as Array<{
      bill_id: string;
      item_id: string;
      quantity: number | string;
      unit_price: number | string;
      cost_price_at_sale: number | string;
      items?: { name?: string; unit?: string } | Array<{ name?: string; unit?: string }> | null;
    }>) {
      const qty = Number(row.quantity);
      const unitPrice = Number(row.unit_price);
      const costAtSale = Number(row.cost_price_at_sale);
      const lineRevenue = qty * unitPrice;
      const lineCogs = qty * costAtSale;

      if (todayBillIds.has(row.bill_id)) {
        todayCogs += lineCogs;
      }

      const joined = Array.isArray(row.items) ? row.items[0] : row.items;
      const catalogItem = input.items.find((i) => i.id === row.item_id);
      const itemName = joined?.name ?? catalogItem?.name ?? row.item_id;
      const unit = joined?.unit ?? catalogItem?.unit ?? 'piece';

      const existing = profitMap.get(row.item_id) ?? {
        itemId: row.item_id,
        itemName,
        unit,
        unitsSold: 0,
        revenue: 0,
        cogs: 0,
        profit: 0,
        marginPct: 0,
      };

      existing.unitsSold = Number((existing.unitsSold + qty).toFixed(2));
      existing.revenue = Number((existing.revenue + lineRevenue).toFixed(2));
      existing.cogs = Number((existing.cogs + lineCogs).toFixed(2));
      existing.profit = Number((existing.revenue - existing.cogs).toFixed(2));
      existing.marginPct =
        existing.revenue > 0
          ? Number(((existing.profit / existing.revenue) * 100).toFixed(1))
          : 0;
      profitMap.set(row.item_id, existing);
    }
  }

  todayCogs = Number(todayCogs.toFixed(2));
  const todayProfit = Number((todaySales - todayCogs - todayExpenses).toFixed(2));

  const udhaarOutstanding = Number(
    input.customers
      .reduce((sum, c) => sum + Math.max(0, c.balance), 0)
      .toFixed(2),
  );

  const pendingSummary = calculatePendingRushSummary(
    input.pendingRushEntries,
    input.items,
  );

  const topItemsByProfit = Array.from(profitMap.values())
    .sort((a, b) => b.profit - a.profit)
    .slice(0, 5);

  return {
    todaySales,
    todayBillsCount,
    todayExpenses,
    todayCogs,
    todayProfit,
    udhaarOutstanding,
    pendingVerificationAmount: pendingSummary.estimatedSales,
    pendingVerificationCount: pendingSummary.count,
    lowStockCount: getLowStockItems(input.items).length,
    salesLast7Days,
    topItemsByProfit,
    itemMargins: computeCatalogMargins(input.items),
  };
}
