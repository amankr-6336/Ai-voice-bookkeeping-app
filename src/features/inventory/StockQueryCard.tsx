import { AlertTriangle, Boxes, Volume2 } from 'lucide-react';
import { speakHindi } from '../../lib/speech';
import type { StockQueryAnswer } from './inventoryService';

export function StockQueryCard({ answer }: { answer: StockQueryAnswer }) {
  return (
    <section
      aria-label="Stock Query Result"
      role="status"
      className="rounded-3xl border-2 border-teal-300 bg-teal-50 p-5 text-stone-900"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Boxes className="h-6 w-6 shrink-0 text-teal-800" aria-hidden="true" />
          <h2 className="text-lg font-extrabold text-teal-950">{answer.headline}</h2>
        </div>
        <button
          type="button"
          onClick={() => speakHindi(answer.spokenText)}
          aria-label="उत्तर सुनें (Speak Answer)"
          className="inline-flex min-h-10 shrink-0 items-center gap-1 rounded-xl bg-white px-3 py-1.5 text-xs font-extrabold text-teal-800 shadow-xs hover:bg-teal-100"
        >
          <Volume2 className="h-4 w-4" aria-hidden="true" />
          सुनें
        </button>
      </div>

      <p className="mt-2 text-sm font-semibold text-teal-900">{answer.spokenText}</p>

      {answer.matchedItems.length > 0 ? (
        <ul className="mt-3 space-y-2">
          {answer.matchedItems.map((item) => {
            const isLow = item.stock <= item.low_stock_threshold;
            return (
              <li
                key={item.id}
                className={`flex items-center justify-between rounded-2xl border px-3.5 py-2.5 text-sm ${
                  isLow
                    ? 'border-amber-300 bg-amber-50 text-amber-950'
                    : 'border-teal-200 bg-white text-stone-900'
                }`}
              >
                <div>
                  <p className="font-extrabold">{item.name}</p>
                  <p className="text-xs opacity-80">
                    न्यूनतम सीमा: {item.low_stock_threshold} {item.unit}
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-base font-extrabold">
                    {item.stock} {item.unit}
                  </p>
                  {isLow ? (
                    <span className="inline-flex items-center gap-1 text-xs font-bold text-amber-800">
                      <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                      कम स्टॉक
                    </span>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      ) : null}
    </section>
  );
}
