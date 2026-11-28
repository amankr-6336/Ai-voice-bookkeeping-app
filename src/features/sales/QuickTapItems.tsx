import { Zap } from 'lucide-react';
import type { Item } from '../../types/database';

interface QuickTapItemsProps {
  items: Item[];
  onSelect: (item: Item) => void;
}

export function QuickTapItems({ items, onSelect }: QuickTapItemsProps) {
  const topItems = items.slice(0, 8);
  if (topItems.length === 0) return null;

  return (
    <section
      aria-label="Quick Tap Top Items"
      className="rounded-3xl border-2 border-stone-200 bg-white p-4 shadow-xs"
    >
      <div className="mb-3 flex items-center gap-2">
        <Zap className="h-5 w-5 text-teal-700" aria-hidden="true" />
        <h2 className="text-base font-extrabold text-stone-900">
          त्वरित बिक्री (शोर होने पर टैप करें)
        </h2>
      </div>

      <div className="grid grid-cols-2 gap-2.5">
        {topItems.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => onSelect(item)}
            className="flex min-h-14 flex-col items-start justify-center rounded-2xl border-2 border-stone-200 bg-stone-50 px-3.5 py-2.5 text-left transition-colors hover:border-teal-600 hover:bg-teal-50 active:bg-teal-100"
          >
            <span className="truncate text-base font-extrabold text-stone-900">
              {item.name}
            </span>
            <span className="text-xs font-bold text-teal-800">
              ₹{item.selling_price}/{item.unit} · {item.stock} बचा
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}
