import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCheck,
  Play,
  Trash2,
} from 'lucide-react';
import { Button } from '../../components/Button';
import { StatusBanner } from '../../components/StatusBanner';
import type { Customer, Item, PaymentMethod } from '../../types/database';
import { findMatchingCustomers } from '../customers/customerService';
import { findMatchingItem } from '../inventory/inventoryService';
import {
  confirmRushEntry,
  estimateRushEntryAmount,
  getRushAudioPlayableUrl,
  isHighConfidenceRushEntry,
  rejectRushEntry,
  type RushReviewOverrides,
  type RushStagingEntry,
} from './rushService';

interface ReviewQueueScreenProps {
  shopId: string;
  entries: RushStagingEntry[];
  items: Item[];
  customers: Customer[];
  loading: boolean;
  error: string | null;
  onRefresh: () => void;
}

const FLAG_LABELS: Record<string, string> = {
  processing: 'प्रोसेस हो रहा है...',
  low_confidence: 'कम विश्वास',
  needs_clarification: 'स्पष्ट करें',
  unclear_item: 'सामान अस्पष्ट',
  unclear_amount: 'रकम अस्पष्ट',
  ambiguous_customer: 'ग्राहक चुनें',
  price_below_cost: 'खरीद से कम भाव',
  negative_stock: 'नेगेटिव स्टॉक',
  unusual_amount: 'असामान्य रकम',
  missing_items: 'सामान नहीं मिला',
  empty_transcript: 'आवाज़ खाली मिली',
  background_processing_failed: 'प्रोसेसिंग विफल',
  voice_query_in_rush: 'सवाल (बिल नहीं)',
};

export function ReviewQueueScreen({
  shopId,
  entries,
  items,
  customers,
  loading,
  error,
  onRefresh,
}: ReviewQueueScreenProps) {
  const [overridesMap, setOverridesMap] = useState<
    Record<string, RushReviewOverrides>
  >({});
  const [audioUrls, setAudioUrls] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const highConfidenceEntries = useMemo(
    () => entries.filter((e) => isHighConfidenceRushEntry(e)),
    [entries],
  );
  const reviewEntries = useMemo(
    () => entries.filter((e) => !isHighConfidenceRushEntry(e)),
    [entries],
  );

  const updateOverride = (entryId: string, patch: RushReviewOverrides) => {
    setOverridesMap((prev) => ({
      ...prev,
      [entryId]: { ...(prev[entryId] ?? {}), ...patch },
    }));
  };

  const handlePlayAudio = async (entry: RushStagingEntry) => {
    setActionError(null);
    const url = await getRushAudioPlayableUrl(entry);
    if (!url) {
      setActionError('इस एंट्री का ऑडियो उपलब्ध नहीं है');
      return;
    }
    setAudioUrls((prev) => ({ ...prev, [entry.id]: url }));
  };

  const handleConfirmOne = async (entry: RushStagingEntry) => {
    setActionError(null);
    setSuccessMsg(null);
    setBusyId(entry.id);
    try {
      await confirmRushEntry({
        shopId,
        entry,
        items,
        customers,
        overrides: overridesMap[entry.id],
      });
      setSuccessMsg('एंट्री पक्की हो गई और खाते/स्टॉक में जुड़ गई।');
      onRefresh();
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'एंट्री सेव नहीं हुई',
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleRejectOne = async (entry: RushStagingEntry) => {
    setActionError(null);
    setSuccessMsg(null);
    setBusyId(entry.id);
    try {
      await rejectRushEntry(shopId, entry);
      setSuccessMsg('गलत एंट्री हटा दी गई।');
      onRefresh();
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'एंट्री हटायी नहीं जा सकी',
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmAllHigh = async () => {
    if (highConfidenceEntries.length === 0) return;
    setActionError(null);
    setSuccessMsg(null);
    setBulkBusy(true);
    let confirmed = 0;

    try {
      for (const entry of highConfidenceEntries) {
        await confirmRushEntry({
          shopId,
          entry,
          items,
          customers,
        });
        confirmed += 1;
      }
      setSuccessMsg(`${confirmed} पक्की एंट्रियां एक साथ सेव हो गईं।`);
      onRefresh();
    } catch (err) {
      setActionError(
        err instanceof Error
          ? `${confirmed} सेव हुईं, आगे त्रुटि: ${err.message}`
          : 'कुछ एंट्रियां सेव नहीं हो सकीं',
      );
      if (confirmed > 0) onRefresh();
    } finally {
      setBulkBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      {error || actionError ? (
        <StatusBanner
          tone="error"
          title="त्रुटि"
          message={error ?? actionError ?? ''}
        />
      ) : null}

      {successMsg ? (
        <StatusBanner tone="success" title="रिव्यू अपडेट" message={successMsg} />
      ) : null}

      {loading ? (
        <div className="rounded-3xl border-2 border-stone-200 bg-white p-6 text-center font-bold text-stone-600">
          रिव्यू क्यू लोड हो रहा है...
        </div>
      ) : entries.length === 0 ? (
        <div className="rounded-3xl border-2 border-stone-200 bg-white p-6 text-center">
          <p className="text-lg font-extrabold text-stone-900">
            कोई पेंडिंग एंट्री नहीं है
          </p>
          <p className="mt-1 text-sm font-medium text-stone-600">
            भीड़ मोड में रिकॉर्ड की गई एंट्रियां यहाँ जांच के लिए आएंगी।
          </p>
        </div>
      ) : (
        <>
          {/* High-confidence batch section */}
          {highConfidenceEntries.length > 0 ? (
            <section
              aria-label="High Confidence Rush Entries"
              className="space-y-3 rounded-3xl border-2 border-emerald-300 bg-emerald-50/70 p-4"
            >
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-extrabold text-emerald-950">
                    पक्के एंट्री ({highConfidenceEntries.length})
                  </h2>
                  <p className="text-xs font-bold text-emerald-800">
                    उच्च विश्वास (High Confidence)
                  </p>
                </div>
              </div>

              <Button
                loading={bulkBusy}
                onClick={() => void handleConfirmAllHigh()}
                icon={<CheckCheck className="h-5 w-5" aria-hidden="true" />}
              >
                सभी पक्के करें (Confirm All · {highConfidenceEntries.length})
              </Button>

              <ul className="space-y-2">
                {highConfidenceEntries.map((entry) => {
                  const est = estimateRushEntryAmount(entry, items);
                  const confPct = Math.round((entry.confidence ?? 0) * 100);
                  return (
                    <li
                      key={entry.id}
                      className="flex items-center justify-between rounded-2xl border border-emerald-200 bg-white p-3"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-extrabold text-stone-900">
                          {entry.transcript || 'ऑडियो एंट्री'}
                        </p>
                        <p className="text-xs font-bold text-emerald-800">
                          ₹{est} · {confPct}% विश्वास
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void handleRejectOne(entry)}
                          disabled={busyId === entry.id || bulkBusy}
                          aria-label="हटाएं"
                          className="min-h-10 rounded-xl border border-stone-300 p-2 text-red-700 hover:bg-red-50"
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleConfirmOne(entry)}
                          disabled={busyId === entry.id || bulkBusy}
                          aria-label="पक्का करें"
                          className="min-h-10 rounded-xl bg-emerald-700 px-3 py-1.5 text-xs font-extrabold text-white hover:bg-emerald-800"
                        >
                          पक्का
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          ) : null}

          {/* Low-confidence / flagged one-by-one review cards */}
          {reviewEntries.length > 0 ? (
            <section
              aria-label="Needs Review Rush Entries"
              className="space-y-3"
            >
              <h2 className="text-base font-extrabold text-stone-900">
                जांच ज़रूरी ({reviewEntries.length})
              </h2>

              <ul className="space-y-3">
                {reviewEntries.map((entry) => {
                  const parsed = entry.parsed_json;
                  const ov = overridesMap[entry.id] ?? {};
                  const firstRawItem = parsed?.items[0];
                  const matchedItem =
                    ov.itemId !== undefined
                      ? items.find((i) => i.id === ov.itemId) ?? null
                      : firstRawItem
                        ? findMatchingItem(items, firstRawItem.name)
                        : null;

                  const qty =
                    ov.quantity ??
                    (firstRawItem && firstRawItem.quantity > 0
                      ? firstRawItem.quantity
                      : 1);

                  const unitPrice =
                    ov.unitPrice ??
                    firstRawItem?.price_override ??
                    matchedItem?.selling_price ??
                    0;

                  const paymentMethod: PaymentMethod =
                    ov.paymentMethod ?? parsed?.payment_method ?? 'cash';

                  const ambiguousMatches = parsed?.customer_name
                    ? findMatchingCustomers(customers, parsed.customer_name)
                    : [];

                  const selectedCustomerId =
                    ov.customerId ??
                    (ambiguousMatches.length === 1 ? ambiguousMatches[0].id : '');

                  const confPct =
                    entry.confidence !== null
                      ? Math.round(entry.confidence * 100)
                      : null;

                  return (
                    <li
                      key={entry.id}
                      className="space-y-3 rounded-3xl border-2 border-amber-400 bg-amber-50/40 p-4"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="text-xs font-bold text-stone-500">
                            {new Date(entry.recorded_at).toLocaleTimeString('hi-IN', {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                            {confPct !== null ? ` · विश्वास ${confPct}%` : ''}
                          </p>
                          <p className="mt-0.5 text-base font-extrabold text-stone-900">
                            {entry.transcript
                              ? `“${entry.transcript}”`
                              : 'ऑडियो रिकॉर्डिंग (प्रोसेस हो रहा है...)'}
                          </p>
                        </div>

                        <button
                          type="button"
                          onClick={() => void handlePlayAudio(entry)}
                          aria-label="ऑडियो चलाएं (Play Audio)"
                          className="inline-flex min-h-10 shrink-0 items-center gap-1 rounded-xl border border-teal-700 bg-white px-3 py-1.5 text-xs font-extrabold text-teal-800 hover:bg-teal-50"
                        >
                          <Play className="h-4 w-4" aria-hidden="true" />
                          सुनें
                        </button>
                      </div>

                      {audioUrls[entry.id] ? (
                        <audio
                          controls
                          src={audioUrls[entry.id]}
                          className="w-full"
                          aria-label="Rush entry audio playback"
                        />
                      ) : null}

                      {entry.flags.length > 0 ? (
                        <div className="flex flex-wrap gap-1.5">
                          {entry.flags.map((flag) => (
                            <span
                              key={flag}
                              className="inline-flex items-center gap-1 rounded-lg bg-amber-200 px-2 py-0.5 text-xs font-extrabold text-amber-950"
                            >
                              <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                              {FLAG_LABELS[flag] ?? flag}
                            </span>
                          ))}
                        </div>
                      ) : null}

                      {parsed && parsed.intent === 'sale' ? (
                        <div className="space-y-2 rounded-2xl bg-white p-3">
                          <select
                            aria-label="सामान चुनें"
                            value={matchedItem?.id ?? ''}
                            onChange={(e) => {
                              const next =
                                items.find((i) => i.id === e.target.value) ?? null;
                              updateOverride(entry.id, {
                                itemId: next?.id ?? null,
                                unitPrice: next ? next.selling_price : unitPrice,
                              });
                            }}
                            className="min-h-11 w-full rounded-xl border border-stone-300 px-2.5 text-sm font-bold"
                          >
                            <option value="">-- सामान चुनें --</option>
                            {items.map((item) => (
                              <option key={item.id} value={item.id}>
                                {item.name} (₹{item.selling_price}/{item.unit})
                              </option>
                            ))}
                          </select>

                          <div className="grid grid-cols-2 gap-2">
                            <input
                              type="number"
                              step="any"
                              min="0.001"
                              aria-label="मात्रा"
                              value={qty}
                              onChange={(e) =>
                                updateOverride(entry.id, {
                                  quantity: Number(e.target.value) || 0,
                                })
                              }
                              className="min-h-10 rounded-xl border border-stone-300 px-2.5 text-sm font-bold"
                            />
                            <input
                              type="number"
                              step="any"
                              min="0"
                              aria-label="भाव"
                              value={unitPrice}
                              onChange={(e) =>
                                updateOverride(entry.id, {
                                  unitPrice: Number(e.target.value) || 0,
                                })
                              }
                              className="min-h-10 rounded-xl border border-stone-300 px-2.5 text-sm font-bold"
                            />
                          </div>

                          <div className="grid grid-cols-3 gap-1.5">
                            {(['cash', 'upi', 'udhaar'] as const).map((m) => (
                              <button
                                key={m}
                                type="button"
                                onClick={() =>
                                  updateOverride(entry.id, { paymentMethod: m })
                                }
                                className={`min-h-10 rounded-xl border text-xs font-extrabold ${
                                  paymentMethod === m
                                    ? 'border-teal-700 bg-teal-700 text-white'
                                    : 'border-stone-300 bg-stone-50 text-stone-800'
                                }`}
                              >
                                {m.toUpperCase()}
                              </button>
                            ))}
                          </div>

                          {paymentMethod === 'udhaar' ? (
                            <select
                              aria-label="ग्राहक चुनें"
                              value={selectedCustomerId}
                              onChange={(e) =>
                                updateOverride(entry.id, {
                                  customerId: e.target.value || null,
                                })
                              }
                              className="min-h-10 w-full rounded-xl border border-stone-300 px-2.5 text-sm font-bold"
                            >
                              <option value="">-- ग्राहक चुनें --</option>
                              {customers.map((c) => (
                                <option key={c.id} value={c.id}>
                                  {c.name}
                                </option>
                              ))}
                            </select>
                          ) : null}
                        </div>
                      ) : null}

                      <div className="grid grid-cols-2 gap-2.5">
                        <Button
                          variant="outline"
                          disabled={busyId === entry.id || bulkBusy}
                          onClick={() => void handleRejectOne(entry)}
                          icon={<Trash2 className="h-4 w-4" aria-hidden="true" />}
                        >
                          हटाएं (Reject)
                        </Button>
                        <Button
                          loading={busyId === entry.id}
                          disabled={!parsed || bulkBusy}
                          onClick={() => void handleConfirmOne(entry)}
                          icon={<Check className="h-4 w-4" aria-hidden="true" />}
                        >
                          पक्का करें
                        </Button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          ) : null}
        </>
      )}
    </div>
  );
}
