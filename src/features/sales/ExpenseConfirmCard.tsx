import { useState, type FormEvent } from 'react';
import { Check, Wallet, X } from 'lucide-react';
import { Button } from '../../components/Button';
import { StatusBanner } from '../../components/StatusBanner';
import { speakHindi } from '../../lib/speech';
import type { ExtractionResult, RecordExpenseResult } from '../../types/database';
import { confirmNormalExpense } from './normalModeService';

interface ExpenseConfirmCardProps {
  shopId: string;
  extraction: ExtractionResult;
  onConfirmed: (result: RecordExpenseResult) => void;
  onCancel: () => void;
}

export function ExpenseConfirmCard({
  shopId,
  extraction,
  onConfirmed,
  onCancel,
}: ExpenseConfirmCardProps) {
  const [amount, setAmount] = useState(
    extraction.amount !== null ? String(extraction.amount) : '',
  );
  const [category, setCategory] = useState(
    extraction.items[0]?.name || 'दुकान खर्च (General)',
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [idempotencyKey] = useState(() => crypto.randomUUID());

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      const result = await confirmNormalExpense({
        shopId,
        amount: Number(amount),
        category,
        idempotencyKey,
      });
      speakHindi(`${result.amount} रुपये का खर्च दर्ज हो गया।`);
      onConfirmed(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'खर्च सेव नहीं हो सका');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section
      aria-label="Confirm Expense"
      className="rounded-3xl border-2 border-teal-500 bg-white p-5 shadow-md"
    >
      <div className="mb-4 flex items-center gap-2">
        <Wallet className="h-6 w-6 text-teal-700" aria-hidden="true" />
        <h2 className="text-lg font-extrabold text-stone-900">
          खर्च पक्का करें (Confirm Expense)
        </h2>
      </div>

      {error ? (
        <div className="mb-3">
          <StatusBanner tone="error" title="त्रुटि" message={error} />
        </div>
      ) : null}

      <form onSubmit={handleSubmit} className="space-y-3">
        <div>
          <label htmlFor="expense-category" className="mb-1 block text-sm font-bold text-stone-700">
            खर्च का विवरण (Category)
          </label>
          <input
            id="expense-category"
            type="text"
            required
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="min-h-12 w-full rounded-2xl border-2 border-stone-300 px-3.5 py-2 text-lg font-bold text-stone-900"
          />
        </div>

        <div>
          <label htmlFor="expense-amount" className="mb-1 block text-sm font-bold text-stone-700">
            रकम ₹ (Amount)
          </label>
          <input
            id="expense-amount"
            type="number"
            step="any"
            min="0.01"
            required
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            className="min-h-12 w-full rounded-2xl border-2 border-stone-300 px-3.5 py-2 text-lg font-bold text-stone-900"
          />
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
            पक्का करें
          </Button>
        </div>
      </form>
    </section>
  );
}
