import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Check,
  Mic,
  ReceiptText,
  Square,
  Volume2,
  X,
} from 'lucide-react';
import { Button } from '../../components/Button';
import { StatusBanner } from '../../components/StatusBanner';
import { speakHindi } from '../../lib/speech';
import type {
  ConfirmBillResult,
  Customer,
  ExtractionResult,
  Item,
  PaymentMethod,
} from '../../types/database';
import { useAudioRecorder } from '../voice/useAudioRecorder';
import { transcribeShopAudio } from '../voice/whisperService';
import { extractEntryFromTranscript } from '../voice/extractService';
import {
  buildSaleReadbackText,
  calculateDraftTotal,
  classifyVoiceReply,
  confirmNormalBill,
  evaluateLineSafetyFlags,
  type SaleDraft,
  type SaleDraftLine,
} from './normalModeService';

interface NormalConfirmCardProps {
  shopId: string;
  draft: SaleDraft;
  items: Item[];
  customers: Customer[];
  isOnline: boolean;
  onConfirmed: (result: ConfirmBillResult) => void;
  onCorrected: (updatedExtraction: ExtractionResult) => void;
  onCancel: () => void;
}

export function NormalConfirmCard({
  shopId,
  draft,
  items,
  customers,
  isOnline,
  onConfirmed,
  onCorrected,
  onCancel,
}: NormalConfirmCardProps) {
  const [lines, setLines] = useState<SaleDraftLine[]>(draft.lines);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>(draft.paymentMethod);
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>(
    draft.selectedCustomerId ?? '',
  );
  const [submitting, setSubmitting] = useState(false);
  const [voiceBusy, setVoiceBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastVoiceReply, setLastVoiceReply] = useState<string | null>(null);
  const [idempotencyKey] = useState(() => crypto.randomUUID());

  // Sync local editable state when a voice correction updates the draft
  useEffect(() => {
    setLines(draft.lines);
    setPaymentMethod(draft.paymentMethod);
    setSelectedCustomerId(draft.selectedCustomerId ?? '');
    setError(null);
  }, [draft]);

  const {
    status: recStatus,
    recordedAudio,
    startRecording,
    stopRecording,
  } = useAudioRecorder();
  const pendingVoiceReplyRef = useRef(false);

  const total = useMemo(() => calculateDraftTotal(lines), [lines]);

  const executeConfirm = useCallback(async () => {
    setError(null);
    setSubmitting(true);
    try {
      const result = await confirmNormalBill({
        shopId,
        customerId: selectedCustomerId || null,
        paymentMethod,
        lines,
        idempotencyKey,
      });
      speakHindi(`बिल पक्का हो गया। कुल ${result.total} रुपये।`);
      onConfirmed(result);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'बिल सेव नहीं हो सका (Bill failed)',
      );
    } finally {
      setSubmitting(false);
    }
  }, [idempotencyKey, lines, onConfirmed, paymentMethod, selectedCustomerId, shopId]);

  useEffect(() => {
    if (!pendingVoiceReplyRef.current || !recordedAudio) return;
    pendingVoiceReplyRef.current = false;

    let active = true;
    const handleReplyAudio = async () => {
      setVoiceBusy(true);
      setError(null);
      try {
        const transcribed = await transcribeShopAudio({
          shopId,
          audioBlob: recordedAudio.blob,
          mimeType: recordedAudio.mimeType,
        });
        if (!active) return;

        const spoken = transcribed.transcript.trim();
        setLastVoiceReply(spoken);
        const kind = classifyVoiceReply(spoken);

        if (kind === 'cancel') {
          onCancel();
          return;
        }

        if (kind === 'confirm') {
          await executeConfirm();
          return;
        }

        // Voice correction: re-run Claude extraction with previous entry as context
        const updated = await extractEntryFromTranscript({
          shopId,
          transcript: spoken,
          previousExtraction: draft.sourceExtraction,
        });
        if (!active) return;
        onCorrected(updated.extraction);
      } catch (err) {
        if (!active) return;
        setError(
          err instanceof Error
            ? err.message
            : 'सुधार समझ नहीं आया (Correction failed)',
        );
      } finally {
        if (active) setVoiceBusy(false);
      }
    };

    void handleReplyAudio();
    return () => {
      active = false;
    };
  }, [draft.sourceExtraction, executeConfirm, onCancel, onCorrected, recordedAudio, shopId]);

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    void executeConfirm();
  };

  const handleVoiceReplyToggle = () => {
    if (voiceBusy || submitting) return;
    if (recStatus === 'recording') {
      pendingVoiceReplyRef.current = true;
      stopRecording();
      return;
    }
    pendingVoiceReplyRef.current = false;
    void startRecording();
  };

  const updateLine = (index: number, patch: Partial<SaleDraftLine>) => {
    setLines((prev) =>
      prev.map((line, idx) => (idx === index ? { ...line, ...patch } : line)),
    );
  };

  const handleReadback = () => {
    const currentDraft: SaleDraft = {
      ...draft,
      lines,
      paymentMethod,
      selectedCustomerId: selectedCustomerId || null,
    };
    speakHindi(buildSaleReadbackText(currentDraft, customers));
  };

  return (
    <section
      aria-label="Normal Mode Bill Confirmation"
      className="rounded-3xl border-2 border-teal-500 bg-white p-5 shadow-md"
    >
      <div className="mb-4 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ReceiptText className="h-6 w-6 text-teal-700" aria-hidden="true" />
          <h2 className="text-lg font-extrabold text-stone-900">
            बिल पक्का करें (Confirm Bill)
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

      {draft.ambiguousCustomers.length > 1 ? (
        <div className="mb-3 rounded-2xl border-2 border-amber-300 bg-amber-50 p-3.5">
          <p className="text-sm font-extrabold text-amber-950">
            एक से ज़्यादा ग्राहक मिले — कृपया चुनें:
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            {draft.ambiguousCustomers.map((cust) => (
              <button
                key={cust.id}
                type="button"
                onClick={() => setSelectedCustomerId(cust.id)}
                className={`min-h-11 rounded-xl border-2 px-3.5 py-2 text-sm font-extrabold ${
                  selectedCustomerId === cust.id
                    ? 'border-teal-700 bg-teal-700 text-white'
                    : 'border-amber-400 bg-white text-stone-900'
                }`}
              >
                {cust.name}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {draft.needsClarification && draft.ambiguousCustomers.length <= 1 ? (
        <div className="mb-3">
          <StatusBanner
            tone="warning"
            title="कृपया जांचें (Check Details)"
            message={draft.needsClarification}
          />
        </div>
      ) : null}

      {lastVoiceReply ? (
        <p className="mb-3 rounded-xl bg-stone-100 px-3 py-2 text-xs font-bold text-stone-700">
          आपका जवाब: “{lastVoiceReply}”
        </p>
      ) : null}

      {error ? (
        <div className="mb-3">
          <StatusBanner tone="error" title="त्रुटि" message={error} />
        </div>
      ) : null}

      <form onSubmit={handleSubmit} className="space-y-4">
        <ul className="space-y-3" aria-label="Bill Line Items">
          {lines.map((line, index) => {
            const flags = evaluateLineSafetyFlags(line);
            const lineTotal = Number((line.quantity * line.unitPrice).toFixed(2));
            return (
              <li
                key={line.key}
                className={`rounded-2xl border-2 p-3.5 ${
                  flags.belowCost || flags.unmatchedItem || flags.unusualAmount
                    ? 'border-amber-400 bg-amber-50/50'
                    : 'border-stone-200 bg-stone-50'
                }`}
              >
                <div className="mb-2 flex items-center justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <label
                      htmlFor={`line-item-${index}`}
                      className="block text-xs font-bold text-stone-600"
                    >
                      सामान ({line.spokenName})
                    </label>
                    <select
                      id={`line-item-${index}`}
                      value={line.matchedItem?.id ?? ''}
                      onChange={(e) => {
                        const chosen = items.find((i) => i.id === e.target.value) ?? null;
                        updateLine(index, {
                          matchedItem: chosen,
                          unit: chosen?.unit ?? line.unit,
                          unitPrice: chosen ? chosen.selling_price : line.unitPrice,
                          priceOverridden: false,
                        });
                      }}
                      className="mt-1 min-h-11 w-full rounded-xl border border-stone-300 bg-white px-2.5 py-1.5 text-base font-extrabold text-stone-900"
                    >
                      <option value="">-- सामान चुनें --</option>
                      {items.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.name} (₹{item.selling_price}/{item.unit})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="text-right">
                    <p className="text-xs font-bold text-stone-500">रकम</p>
                    <p className="text-lg font-extrabold text-stone-900">₹{lineTotal}</p>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label
                      htmlFor={`line-qty-${index}`}
                      className="block text-xs font-bold text-stone-600"
                    >
                      मात्रा ({line.unit})
                    </label>
                    <input
                      id={`line-qty-${index}`}
                      type="number"
                      step="any"
                      min="0.001"
                      required
                      value={line.quantity}
                      onChange={(e) =>
                        updateLine(index, { quantity: Number(e.target.value) || 0 })
                      }
                      className="mt-1 min-h-11 w-full rounded-xl border border-stone-300 bg-white px-3 py-1.5 text-base font-extrabold text-stone-900"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor={`line-price-${index}`}
                      className="block text-xs font-bold text-stone-600"
                    >
                      भाव ₹ / {line.unit}
                    </label>
                    <input
                      id={`line-price-${index}`}
                      type="number"
                      step="any"
                      min="0"
                      required
                      value={line.unitPrice}
                      onChange={(e) => {
                        const nextPrice = Number(e.target.value) || 0;
                        updateLine(index, {
                          unitPrice: nextPrice,
                          priceOverridden: line.matchedItem
                            ? nextPrice !== line.matchedItem.selling_price
                            : true,
                        });
                      }}
                      className="mt-1 min-h-11 w-full rounded-xl border border-stone-300 bg-white px-3 py-1.5 text-base font-extrabold text-stone-900"
                    />
                  </div>
                </div>

                {flags.belowCost && line.matchedItem ? (
                  <p className="mt-2 flex items-center gap-1.5 text-xs font-extrabold text-red-700">
                    <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                    खरीद भाव ₹{line.matchedItem.cost_price} से कम है, ठीक है?
                  </p>
                ) : null}

                {flags.negativeStock && line.matchedItem ? (
                  <p className="mt-1 flex items-center gap-1.5 text-xs font-extrabold text-amber-800">
                    <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                    चेतावनी: स्टॉक 0 से कम हो जाएगा (मौजूदा: {line.matchedItem.stock}{' '}
                    {line.matchedItem.unit})
                  </p>
                ) : null}

                {flags.unusualAmount ? (
                  <p className="mt-1 flex items-center gap-1.5 text-xs font-extrabold text-amber-800">
                    <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                    असामान्य रकम/मात्रा — कृपया ध्यान से जांचें
                  </p>
                ) : null}
              </li>
            );
          })}
        </ul>

        {/* Payment Method Switcher */}
        <div>
          <span className="mb-1.5 block text-sm font-bold text-stone-700">
            भुगतान का तरीका (Payment)
          </span>
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                ['cash', 'नकद Cash'],
                ['upi', 'UPI'],
                ['udhaar', 'उधार'],
              ] as const
            ).map(([method, label]) => (
              <button
                key={method}
                type="button"
                onClick={() => setPaymentMethod(method)}
                className={`min-h-12 rounded-2xl border-2 px-2 py-2 text-sm font-extrabold transition-colors ${
                  paymentMethod === method
                    ? 'border-teal-700 bg-teal-700 text-white'
                    : 'border-stone-300 bg-white text-stone-800'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* Customer Selector (required for udhaar, optional otherwise) */}
        <div>
          <label
            htmlFor="bill-customer"
            className="mb-1 block text-sm font-bold text-stone-700"
          >
            ग्राहक {paymentMethod === 'udhaar' ? '(उधार के लिए ज़रूरी)' : '(वैकल्पिक)'}
          </label>
          <select
            id="bill-customer"
            value={selectedCustomerId}
            required={paymentMethod === 'udhaar'}
            onChange={(e) => setSelectedCustomerId(e.target.value)}
            className="min-h-12 w-full rounded-2xl border-2 border-stone-300 bg-white px-3.5 py-2 text-base font-bold text-stone-900"
          >
            <option value="">Walk-in ग्राहक (नकद/UPI)</option>
            {customers.map((customer) => (
              <option key={customer.id} value={customer.id}>
                {customer.name} (बाकी ₹{customer.balance})
              </option>
            ))}
          </select>
        </div>

        <div className="rounded-2xl bg-teal-900 p-4 text-center text-white">
          <p className="text-xs font-bold uppercase tracking-wider text-teal-200">
            कुल बिल (Total Amount)
          </p>
          <p className="text-3xl font-extrabold">₹{total}</p>
        </div>

        {/* Voice Confirmation ("haan") or Correction ("nahi, teen kilo") */}
        <button
          type="button"
          onClick={handleVoiceReplyToggle}
          disabled={!isOnline || voiceBusy || submitting}
          className={`flex min-h-13 w-full items-center justify-center gap-2 rounded-2xl border-2 px-4 py-3 text-base font-extrabold transition-colors disabled:opacity-55 ${
            recStatus === 'recording'
              ? 'border-red-600 bg-red-600 text-white'
              : 'border-teal-700 bg-teal-50 text-teal-900 hover:bg-teal-100'
          }`}
        >
          {recStatus === 'recording' ? (
            <>
              <Square className="h-5 w-5 fill-current" aria-hidden="true" />
              <span>बोलकर रुकें (Stop Voice Reply)</span>
            </>
          ) : (
            <>
              <Mic className="h-5 w-5" aria-hidden="true" />
              <span>
                {voiceBusy
                  ? 'सुधार समझ रहे हैं...'
                  : 'बोलकर पक्का करें या बदलें ("हाँ" / "नहीं, 3 किलो")'}
              </span>
            </>
          )}
        </button>

        <div className="grid grid-cols-2 gap-3">
          <Button
            variant="outline"
            onClick={onCancel}
            disabled={submitting || voiceBusy}
            icon={<X className="h-5 w-5" aria-hidden="true" />}
          >
            रद्द करें
          </Button>
          <Button
            type="submit"
            loading={submitting}
            disabled={voiceBusy}
            icon={<Check className="h-5 w-5" aria-hidden="true" />}
          >
            पक्का करें
          </Button>
        </div>
      </form>
    </section>
  );
}
