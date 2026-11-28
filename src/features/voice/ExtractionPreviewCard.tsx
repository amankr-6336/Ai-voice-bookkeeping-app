import { AlertCircle, CheckCircle2, HelpCircle, Sparkles } from 'lucide-react';
import { StatusBanner } from '../../components/StatusBanner';
import type { ExtractionIntent, ExtractionResult } from '../../types/database';

const INTENT_LABELS: Record<ExtractionIntent, string> = {
  sale: 'बिक्री (Sale)',
  add_stock: 'स्टॉक खरीद (Add Stock)',
  udhaar_received: 'उधार वसूली (Udhaar Received)',
  expense: 'खर्च (Expense)',
  query: 'सवाल (Voice Query)',
};

const PAYMENT_LABELS: Record<string, string> = {
  cash: 'नकद (Cash)',
  upi: 'UPI',
  udhaar: 'उधार (Udhaar)',
};

export function ExtractionPreviewCard({
  extraction,
}: {
  extraction: ExtractionResult;
}) {
  const confidencePct = Math.round(extraction.confidence * 100);
  const lowConfidence = extraction.confidence < 0.7 || Boolean(extraction.needs_clarification);

  return (
    <section
      aria-label="Extracted Entry Preview"
      className="rounded-2xl border-2 border-teal-300 bg-teal-50/70 p-4 text-stone-900"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-teal-800 px-3 py-1 text-xs font-extrabold text-white">
          <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
          {INTENT_LABELS[extraction.intent]}
        </span>
        <span
          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-extrabold ${
            lowConfidence
              ? 'bg-amber-200 text-amber-950'
              : 'bg-emerald-200 text-emerald-950'
          }`}
        >
          {lowConfidence ? (
            <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />
          ) : (
            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          विश्वास: {confidencePct}%
        </span>
      </div>

      {extraction.needs_clarification ? (
        <div className="mt-3">
          <StatusBanner
            tone="warning"
            title="पुष्टि ज़रूरी है (Needs Clarification)"
            message={extraction.needs_clarification}
          />
        </div>
      ) : null}

      <dl className="mt-3 grid grid-cols-2 gap-2 text-sm">
        {extraction.customer_name ? (
          <div className="rounded-xl bg-white p-2.5">
            <dt className="text-xs font-bold text-stone-500">ग्राहक (Customer)</dt>
            <dd className="font-extrabold text-stone-900">{extraction.customer_name}</dd>
          </div>
        ) : null}

        {extraction.payment_method ? (
          <div className="rounded-xl bg-white p-2.5">
            <dt className="text-xs font-bold text-stone-500">भुगतान (Payment)</dt>
            <dd className="font-extrabold text-stone-900">
              {PAYMENT_LABELS[extraction.payment_method] ?? extraction.payment_method}
            </dd>
          </div>
        ) : null}

        {extraction.amount !== null ? (
          <div className="rounded-xl bg-white p-2.5">
            <dt className="text-xs font-bold text-stone-500">रकम (Amount)</dt>
            <dd className="font-extrabold text-stone-900">₹{extraction.amount}</dd>
          </div>
        ) : null}

        {extraction.query_type ? (
          <div className="rounded-xl bg-white p-2.5">
            <dt className="text-xs font-bold text-stone-500">सवाल प्रकार (Query)</dt>
            <dd className="flex items-center gap-1 font-extrabold text-stone-900">
              <HelpCircle className="h-4 w-4 text-teal-700" aria-hidden="true" />
              {extraction.query_type}
            </dd>
          </div>
        ) : null}
      </dl>

      {extraction.items.length > 0 ? (
        <ul className="mt-3 space-y-2" aria-label="Extracted Items">
          {extraction.items.map((item, idx) => (
            <li
              key={`${item.name}-${idx}`}
              className="flex items-center justify-between rounded-xl border border-teal-200 bg-white px-3 py-2 text-sm"
            >
              <div>
                <p className="font-extrabold text-stone-900">{item.name}</p>
                <p className="text-xs font-semibold text-stone-600">
                  {item.quantity} {item.unit}
                  {item.cost_price !== null ? ` · खरीद ₹${item.cost_price}` : ''}
                  {item.selling_price !== null ? ` · बिक्री ₹${item.selling_price}` : ''}
                </p>
              </div>
              {item.price_override !== null ? (
                <span className="rounded-lg bg-amber-100 px-2 py-1 text-xs font-extrabold text-amber-900">
                  Override ₹{item.price_override}
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}

      <p className="mt-3 text-xs font-semibold text-teal-900">
        प्रीव्यू मात्र (Preview only — खाता अभी अपडेट नहीं हुआ है)
      </p>
    </section>
  );
}
