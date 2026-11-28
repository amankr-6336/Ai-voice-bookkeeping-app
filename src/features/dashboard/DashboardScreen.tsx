import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Clock,
  HandCoins,
  IndianRupee,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { StatusBanner } from '../../components/StatusBanner';
import type { Customer, Item } from '../../types/database';
import type { RushStagingEntry } from '../rush/rushService';
import {
  fetchDashboardMetrics,
  type DashboardMetrics,
} from './dashboardService';

interface DashboardScreenProps {
  shopId: string;
  items: Item[];
  customers: Customer[];
  pendingRushEntries: RushStagingEntry[];
  onOpenReview: () => void;
  onOpenInventory: () => void;
}

export function DashboardScreen({
  shopId,
  items,
  customers,
  pendingRushEntries,
  onOpenReview,
  onOpenInventory,
}: DashboardScreenProps) {
  const [metrics, setMetrics] = useState<DashboardMetrics | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        const res = await fetchDashboardMetrics({
          shopId,
          items,
          customers,
          pendingRushEntries,
        });
        if (active) setMetrics(res);
      } catch (err) {
        if (active) {
          setError(
            err instanceof Error ? err.message : 'डैशबोर्ड लोड नहीं हो सका',
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    };

    void load();
    return () => {
      active = false;
    };
  }, [customers, items, pendingRushEntries, shopId]);

  if (loading) {
    return (
      <div className="rounded-3xl border-2 border-stone-200 bg-white p-6 text-center font-bold text-stone-600">
        डैशबोर्ड लोड हो रहा है...
      </div>
    );
  }

  if (error) {
    return <StatusBanner tone="error" title="डैशबोर्ड त्रुटि" message={error} />;
  }

  if (!metrics) return null;

  const maxDaySales = Math.max(
    1,
    ...metrics.salesLast7Days.map((d) => d.sales),
  );
  const maxItemProfit = Math.max(
    1,
    ...metrics.topItemsByProfit.map((i) => Math.max(0, i.profit)),
  );

  return (
    <div className="space-y-4">
      {/* 6 Required Analytics Cards */}
      <section aria-label="Analytics Summary Cards" className="grid grid-cols-2 gap-3">
        <div className="rounded-3xl border-2 border-teal-200 bg-white p-4">
          <div className="flex items-center gap-1.5 text-xs font-extrabold text-teal-800">
            <IndianRupee className="h-4 w-4" aria-hidden="true" />
            <span>आज की बिक्री</span>
          </div>
          <p className="mt-1 text-2xl font-extrabold text-stone-900">
            ₹{metrics.todaySales}
          </p>
          <p className="text-xs font-semibold text-stone-600">
            {metrics.todayBillsCount} पक्के बिल
          </p>
          {metrics.pendingVerificationCount > 0 ? (
            <p className="mt-1 text-[11px] font-extrabold text-amber-700">
              ({metrics.pendingVerificationAmount} सत्यापन बाकी)
            </p>
          ) : null}
        </div>

        <div className="rounded-3xl border-2 border-emerald-200 bg-white p-4">
          <div className="flex items-center gap-1.5 text-xs font-extrabold text-emerald-800">
            <TrendingUp className="h-4 w-4" aria-hidden="true" />
            <span>आज का मुनाफा</span>
          </div>
          <p
            className={`mt-1 text-2xl font-extrabold ${
              metrics.todayProfit >= 0 ? 'text-emerald-800' : 'text-red-700'
            }`}
          >
            ₹{metrics.todayProfit}
          </p>
          <p className="text-xs font-semibold text-stone-600">
            लागत ₹{metrics.todayCogs} घटाकर
          </p>
        </div>

        <div className="rounded-3xl border-2 border-stone-200 bg-white p-4">
          <div className="flex items-center gap-1.5 text-xs font-extrabold text-stone-700">
            <Wallet className="h-4 w-4" aria-hidden="true" />
            <span>आज का खर्च</span>
          </div>
          <p className="mt-1 text-2xl font-extrabold text-stone-900">
            ₹{metrics.todayExpenses}
          </p>
          <p className="text-xs font-semibold text-stone-500">पुष्ट खर्च</p>
        </div>

        <div className="rounded-3xl border-2 border-stone-200 bg-white p-4">
          <div className="flex items-center gap-1.5 text-xs font-extrabold text-red-800">
            <HandCoins className="h-4 w-4" aria-hidden="true" />
            <span>उधार बकाया</span>
          </div>
          <p className="mt-1 text-2xl font-extrabold text-red-700">
            ₹{metrics.udhaarOutstanding}
          </p>
          <p className="text-xs font-semibold text-stone-500">सभी ग्राहक</p>
        </div>

        <button
          type="button"
          onClick={onOpenReview}
          className="rounded-3xl border-2 border-amber-300 bg-amber-50 p-4 text-left hover:bg-amber-100"
        >
          <div className="flex items-center gap-1.5 text-xs font-extrabold text-amber-900">
            <Clock className="h-4 w-4" aria-hidden="true" />
            <span>सत्यापन बाकी</span>
          </div>
          <p className="mt-1 text-2xl font-extrabold text-amber-950">
            ₹{metrics.pendingVerificationAmount}
          </p>
          <p className="text-xs font-bold text-amber-800">
            {metrics.pendingVerificationCount} पेंडिंग एंट्री →
          </p>
        </button>

        <button
          type="button"
          onClick={onOpenInventory}
          className="rounded-3xl border-2 border-amber-300 bg-amber-50 p-4 text-left hover:bg-amber-100"
        >
          <div className="flex items-center gap-1.5 text-xs font-extrabold text-amber-900">
            <AlertTriangle className="h-4 w-4" aria-hidden="true" />
            <span>कम स्टॉक सामान</span>
          </div>
          <p className="mt-1 text-2xl font-extrabold text-amber-950">
            {metrics.lowStockCount}
          </p>
          <p className="text-xs font-bold text-amber-800">स्टॉक देखें →</p>
        </button>
      </section>

      {/* Chart 1: Sales over the last 7 days */}
      <section
        aria-label="Sales Last 7 Days Chart"
        className="rounded-3xl border-2 border-stone-200 bg-white p-5"
      >
        <div className="mb-4 flex items-center gap-2">
          <BarChart3 className="h-5 w-5 text-teal-700" aria-hidden="true" />
          <h2 className="text-base font-extrabold text-stone-900">
            पिछले 7 दिनों की बिक्री (Last 7 Days)
          </h2>
        </div>

        <div className="grid h-40 grid-cols-7 items-end gap-2">
          {metrics.salesLast7Days.map((day) => {
            const pct = Math.max(
              day.sales > 0 ? 12 : 4,
              Math.round((day.sales / maxDaySales) * 100),
            );
            return (
              <div
                key={day.dateKey}
                className="flex h-full flex-col items-center justify-end gap-1"
              >
                <span className="text-[10px] font-extrabold text-stone-700">
                  {day.sales > 0 ? `₹${Math.round(day.sales)}` : '0'}
                </span>
                <div
                  role="img"
                  aria-label={`${day.label}: ₹${day.sales}`}
                  style={{ height: `${pct}%` }}
                  className={`w-full rounded-t-xl transition-all ${
                    day.sales > 0 ? 'bg-teal-700' : 'bg-stone-200'
                  }`}
                />
                <span className="text-[11px] font-bold text-stone-600">
                  {day.label}
                </span>
              </div>
            );
          })}
        </div>
      </section>

      {/* Chart 2: Top items by profit */}
      <section
        aria-label="Top Items by Profit Chart"
        className="rounded-3xl border-2 border-stone-200 bg-white p-5"
      >
        <h2 className="mb-3 text-base font-extrabold text-stone-900">
          मुनाफे से शीर्ष सामान (Top Items by Profit · 7d)
        </h2>

        {metrics.topItemsByProfit.length === 0 ? (
          <p className="text-sm font-semibold text-stone-500">
            पिछले 7 दिनों में कोई पक्की बिक्री दर्ज नहीं है।
          </p>
        ) : (
          <ul className="space-y-3">
            {metrics.topItemsByProfit.map((item) => {
              const widthPct = Math.max(
                8,
                Math.round((Math.max(0, item.profit) / maxItemProfit) * 100),
              );
              return (
                <li key={item.itemId} className="space-y-1">
                  <div className="flex items-center justify-between text-sm">
                    <span className="font-extrabold text-stone-900">
                      {item.itemName}{' '}
                      <span className="text-xs font-semibold text-stone-500">
                        ({item.unitsSold} {item.unit})
                      </span>
                    </span>
                    <span className="font-extrabold text-emerald-800">
                      ₹{item.profit} ({item.marginPct}%)
                    </span>
                  </div>
                  <div className="h-3 w-full overflow-hidden rounded-full bg-stone-100">
                    <div
                      style={{ width: `${widthPct}%` }}
                      className="h-full rounded-full bg-emerald-600"
                    />
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* Per-item Catalog Margin */}
      <section
        aria-label="Per Item Margin"
        className="rounded-3xl border-2 border-stone-200 bg-white p-5"
      >
        <h2 className="mb-3 text-base font-extrabold text-stone-900">
          प्रति सामान मार्जिन (Per-Item Margin)
        </h2>

        {metrics.itemMargins.length === 0 ? (
          <p className="text-sm font-semibold text-stone-500">कोई सामान नहीं है।</p>
        ) : (
          <ul className="space-y-2">
            {metrics.itemMargins.map((item) => (
              <li
                key={item.itemId}
                className="flex items-center justify-between rounded-2xl border border-stone-200 bg-stone-50 px-3.5 py-2.5 text-sm"
              >
                <div>
                  <p className="font-extrabold text-stone-900">{item.name}</p>
                  <p className="text-xs font-semibold text-stone-600">
                    खरीद ₹{item.costPrice} → बिक्री ₹{item.sellingPrice}/{item.unit}
                  </p>
                </div>
                <div className="text-right">
                  <p className="font-extrabold text-teal-800">
                    ₹{item.marginPerUnit}/{item.unit}
                  </p>
                  <p className="text-xs font-bold text-stone-600">
                    {item.marginPct}% मार्जिन
                  </p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
