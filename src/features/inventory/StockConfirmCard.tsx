import { useMemo, useState, type FormEvent } from 'react';
import { Check, PackagePlus, Volume2, X } from 'lucide-react';
import { Button } from '../../components/Button';
import { StatusBanner } from '../../components/StatusBanner';
import { speakHindi } from '../../lib/speech';
import type { ConfirmPurchaseResult, Item } from '../../types/database';
import {
  buildStockReadbackText,
  confirmVoicePurchase,
  type StockDraft,
} from './inventoryService';

interface StockConfirmCardProps {
  shopId: string;
  draft: StockDraft;
  onConfirmed: (payload: {
    result: ConfirmPurchaseResult;
    item: Item;
    createdNewItem: boolean;
  }) => void;
  onCancel: () => void;
}

export function StockConfirmCard({
  shopId,
  draft,
  onConfirmed,
  onCancel,
}: StockConfirmCardProps) {
  const [name, setName] = useState(draft.name);
  const [quantity, setQuantity] = useState(String(draft.quantity));
  const [unit, setUnit] = useState(draft.unit);
  const [costPrice, setCostPrice] = useState(String(draft.costPrice));
  const [sellingPrice, setSellingPrice] = useState(
    draft.sellingPrice !== null ? String(draft.sellingPrice) : '',
  );

  const parsedQty = Number(quantity);
  const parsedCost = Number(costPrice);
  const parsedSelling = sellingPrice.trim() ? Number(sellingPrice) : null;

  const costChanged = Boolean(
    draft.matchedItem &&
      Number.isFinite(parsedCost) &&
      parsedCost !== draft.matchedItem.cost_price,
  );

  const [updateCostPrice, setUpdateCostPrice] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [idempotencyKey] = useState(() => crypto.randomUUID());

  const totalPurchaseAmount = useMemo(() => {
    if (!Number.isFinite(parsedQty) || !Number.isFinite(parsedCost)) return 0;
    return Number((parsedQty * parsedCost).toFixed(2));
  }, [parsedCost, parsedQty]);

  const handleReadback = () => {
    const text = buildStockReadbackText({
      name,
      quantity: Number.isFinite(parsedQty) ? parsedQty : 1,
      unit,
      costPrice: Number.isFinite(parsedCost) ? parsedCost : 0,
      sellingPrice: parsedSelling,
      matchedItem: draft.matchedItem,
    });
    speakHindi(text);
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      const outcome = await confirmVoicePurchase({
        shopId,
        matchedItem: draft.matchedItem,
        name,
        unit,
        quantity: parsedQty,
        costPrice: parsedCost,
        sellingPrice: parsedSelling,
        updateCostPrice,
        idempotencyKey,
      });

      const confirmSpeech = `${outcome.item.name} का स्टॉक अपडेट हो गया। अब कुल ${outcome.result.new_stock} ${outcome.item.unit} है।`;
      speakHindi(confirmSpeech);
      onConfirmed(outcome);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'स्टॉक सेव नहीं हो सका (Save failed)',
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section
      aria-label="Confirm Stock Purchase"
      className="rounded-3xl border-2 border-teal-400 bg-white p-5 shadow-sm"
    >
      <div className="mb-4 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <PackagePlus className="h-6 w-6 text-teal-700" aria-hidden="true" />
          <h2 className="text-lg font-extrabold text-stone-900">
            स्टॉक खरीद की पुष्टि (Confirm Stock)
          </h2>
        </div>

        <button
          type="button"
          onClick={handleReadback}
          aria-label="हिंदी में सुनें (Read back)"
          className="inline-flex min-h-10 items-center gap-1 rounded-xl bg-teal-50 px-3 py-1.5 text-xs font-extrabold text-teal-800 hover:bg-teal-100"
        >
          <Volume2 className="h-4 w-4" aria-hidden="true" />
          सुनें
        </button>
      </div>

      {!draft.matchedItem ? (
        <div className="mb-3">
          <StatusBanner
            tone="info"
            title="नया सामान (New Item)"
            message={`"${name}" सूची में नहीं था — पुष्टि करने पर यह अपने-आप जुड़ जाएगा।`}
          />
        </div>
      ) : null}

      {error ? (
        <div className="mb-3">
          <StatusBanner tone="error" title="त्रुटि" message={error} />
        </div>
      ) : null}

      <form onSubmit={handleSubmit} className="space-y-3">
        <div>
          <label htmlFor="stock-item-name" className="mb-1 block text-sm font-bold text-stone-700">
            सामान (Item Name)
          </label>
          <input
            id="stock-item-name"
            type="text"
            required
            disabled={Boolean(draft.matchedItem)}
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="min-h-12 w-full rounded-2xl border-2 border-stone-300 px-3.5 py-2.5 text-lg font-bold text-stone-900 disabled:bg-stone-100"
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="stock-qty" className="mb-1 block text-sm font-bold text-stone-700">
              मात्रा (Qty)
            </label>
            <input
              id="stock-qty"
              type="number"
              step="any"
              min="0.001"
              required
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
              className="min-h-12 w-full rounded-2xl border-2 border-stone-300 px-3.5 py-2.5 text-lg font-bold text-stone-900"
            />
          </div>

          <div>
            <label htmlFor="stock-unit" className="mb-1 block text-sm font-bold text-stone-700">
              इकाई (Unit)
            </label>
            <input
              id="stock-unit"
              type="text"
              required
              disabled={Boolean(draft.matchedItem)}
              value={unit}
              onChange={(e) => setUnit(e.target.value)}
              className="min-h-12 w-full rounded-2xl border-2 border-stone-300 px-3.5 py-2.5 text-lg font-bold text-stone-900 disabled:bg-stone-100"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="stock-cost" className="mb-1 block text-sm font-bold text-stone-700">
              खरीद भाव (₹ Cost)
            </label>
            <input
              id="stock-cost"
              type="number"
              step="any"
              min="0"
              required
              value={costPrice}
              onChange={(e) => setCostPrice(e.target.value)}
              className="min-h-12 w-full rounded-2xl border-2 border-stone-300 px-3.5 py-2.5 text-lg font-bold text-stone-900"
            />
          </div>

          <div>
            <label htmlFor="stock-selling" className="mb-1 block text-sm font-bold text-stone-700">
              बिक्री भाव (₹ Selling)
            </label>
            <input
              id="stock-selling"
              type="number"
              step="any"
              min="0"
              value={sellingPrice}
              onChange={(e) => setSellingPrice(e.target.value)}
              placeholder="वैकल्पिक"
              className="min-h-12 w-full rounded-2xl border-2 border-stone-300 px-3.5 py-2.5 text-lg font-bold text-stone-900"
            />
          </div>
        </div>

        {costChanged && draft.matchedItem ? (
          <label className="flex cursor-pointer items-start gap-3 rounded-2xl border-2 border-amber-300 bg-amber-50 p-3.5 text-sm font-bold text-amber-950">
            <input
              type="checkbox"
              checked={updateCostPrice}
              onChange={(e) => setUpdateCostPrice(e.target.checked)}
              className="mt-1 h-5 w-5 accent-teal-700"
            />
            <span>
              खरीद भाव ₹{draft.matchedItem.cost_price} से बदलकर ₹{costPrice} हो गया है — क्या कैटलॉग का खरीद भाव अपडेट करें?
            </span>
          </label>
        ) : null}

        <div className="rounded-2xl bg-stone-100 p-3.5 text-center">
          <p className="text-xs font-bold uppercase text-stone-600">
            कुल खरीद रकम (Total Purchase)
          </p>
          <p className="text-2xl font-extrabold text-stone-900">₹{totalPurchaseAmount}</p>
        </div>

        <div className="grid grid-cols-2 gap-3 pt-1">
          <Button
            variant="outline"
            onClick={onCancel}
            disabled={submitting}
            icon={<X className="h-5 w-5" aria-hidden="true" />}
          >
            रद्द करें
          </Button>
          <Button
            type="submit"
            loading={submitting}
            icon={<Check className="h-5 w-5" aria-hidden="true" />}
          >
            पक्का करें (Confirm)
          </Button>
        </div>
      </form>
    </section>
  );
}
