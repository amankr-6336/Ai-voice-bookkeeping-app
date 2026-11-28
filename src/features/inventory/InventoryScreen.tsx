import { useMemo, useState } from 'react';
import { AlertTriangle, Package, Plus, Search } from 'lucide-react';
import { StatusBanner } from '../../components/StatusBanner';
import type { ConfirmPurchaseResult, Item } from '../../types/database';
import { getLowStockItems, type StockDraft } from './inventoryService';
import { StockConfirmCard } from './StockConfirmCard';

interface InventoryScreenProps {
  shopId: string;
  items: Item[];
  loading: boolean;
  error: string | null;
  onRefresh: () => void;
}

export function InventoryScreen({
  shopId,
  items,
  loading,
  error,
  onRefresh,
}: InventoryScreenProps) {
  const [search, setSearch] = useState('');
  const [restockDraft, setRestockDraft] = useState<StockDraft | null>(null);
  const [successNotice, setSuccessNotice] = useState<string | null>(null);

  const lowStockItems = useMemo(() => getLowStockItems(items), [items]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (item) =>
        item.name.toLowerCase().includes(q) ||
        item.aliases.some((alias) => alias.toLowerCase().includes(q)),
    );
  }, [items, search]);

  const handleOpenRestock = (item: Item) => {
    setSuccessNotice(null);
    setRestockDraft({
      name: item.name,
      quantity: 10,
      unit: item.unit,
      costPrice: item.cost_price,
      sellingPrice: item.selling_price,
      matchedItem: item,
    });
  };

  const handleOpenNewItem = () => {
    setSuccessNotice(null);
    setRestockDraft({
      name: '',
      quantity: 1,
      unit: 'kg',
      costPrice: 0,
      sellingPrice: 0,
      matchedItem: null,
    });
  };

  const handleConfirmed = ({
    result,
    item,
    createdNewItem,
  }: {
    result: ConfirmPurchaseResult;
    item: Item;
    createdNewItem: boolean;
  }) => {
    setRestockDraft(null);
    setSuccessNotice(
      createdNewItem
        ? `${item.name} नया सामान जुड़ गया (${result.new_stock} ${item.unit})`
        : `${item.name} का स्टॉक अपडेट: ${result.new_stock} ${item.unit}`,
    );
    onRefresh();
  };

  return (
    <div className="space-y-4">
      {error ? (
        <StatusBanner tone="error" title="स्टॉक लोड नहीं हुआ" message={error} />
      ) : null}

      {successNotice ? (
        <StatusBanner tone="success" title="स्टॉक अपडेट हुआ" message={successNotice} />
      ) : null}

      {lowStockItems.length > 0 ? (
        <StatusBanner
          tone="warning"
          title={`कम स्टॉक अलर्ट (${lowStockItems.length} सामान)`}
          message={lowStockItems
            .map((item) => `${item.name} (${item.stock} ${item.unit})`)
            .join(', ')}
        />
      ) : null}

      {restockDraft ? (
        <StockConfirmCard
          shopId={shopId}
          draft={restockDraft}
          onConfirmed={handleConfirmed}
          onCancel={() => setRestockDraft(null)}
        />
      ) : null}

      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <Search
            className="pointer-events-none absolute top-1/2 left-3.5 h-5 w-5 -translate-y-1/2 text-stone-400"
            aria-hidden="true"
          />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="सामान खोजें (Search item...)"
            aria-label="सामान खोजें"
            className="min-h-12 w-full rounded-2xl border-2 border-stone-300 bg-white pr-4 pl-10 text-base text-stone-900 focus:border-teal-700 focus:outline-none"
          />
        </div>
        <button
          type="button"
          onClick={handleOpenNewItem}
          className="inline-flex min-h-12 shrink-0 items-center gap-1.5 rounded-2xl bg-teal-700 px-4 py-2.5 text-sm font-extrabold text-white hover:bg-teal-800"
        >
          <Plus className="h-5 w-5" aria-hidden="true" />
          नया सामान
        </button>
      </div>

      {loading ? (
        <div className="rounded-3xl border-2 border-stone-200 bg-white p-6 text-center text-base font-bold text-stone-600">
          स्टॉक लोड हो रहा है...
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="rounded-3xl border-2 border-stone-200 bg-white p-6 text-center">
          <Package className="mx-auto mb-2 h-8 w-8 text-stone-400" aria-hidden="true" />
          <p className="text-base font-bold text-stone-700">कोई सामान नहीं मिला</p>
          <p className="mt-1 text-sm text-stone-500">
            माइक दबाकर बोलें: &quot;चावल 50 किलो, खरीद 40 रुपये, बेचना 48 रुपये&quot;
          </p>
        </div>
      ) : (
        <ul className="space-y-3" aria-label="Inventory Items List">
          {filteredItems.map((item) => {
            const isLow = item.stock <= item.low_stock_threshold;
            const margin = Number((item.selling_price - item.cost_price).toFixed(2));
            return (
              <li
                key={item.id}
                className={`rounded-3xl border-2 bg-white p-4 shadow-xs ${
                  isLow ? 'border-amber-300' : 'border-stone-200'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <h3 className="truncate text-lg font-extrabold text-stone-900">
                        {item.name}
                      </h3>
                      {isLow ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-extrabold text-amber-900">
                          <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                          कम स्टॉक
                        </span>
                      ) : null}
                    </div>
                    <p className="mt-1 text-sm font-semibold text-stone-600">
                      खरीद ₹{item.cost_price} · बिक्री ₹{item.selling_price} · मुनाफा ₹{margin}/{item.unit}
                    </p>
                  </div>

                  <div className="shrink-0 text-right">
                    <p
                      className={`text-xl font-extrabold ${
                        item.stock < 0
                          ? 'text-red-700'
                          : isLow
                            ? 'text-amber-700'
                            : 'text-teal-800'
                      }`}
                    >
                      {item.stock} {item.unit}
                    </p>
                    <button
                      type="button"
                      onClick={() => handleOpenRestock(item)}
                      className="mt-1.5 inline-flex min-h-10 items-center gap-1 rounded-xl border border-teal-700 px-3 py-1 text-xs font-extrabold text-teal-800 hover:bg-teal-50"
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      स्टॉक जोड़ें
                    </button>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
