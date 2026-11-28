import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Edit3,
  Layers,
  Mic,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { Button } from '../../components/Button';
import { StatusBanner } from '../../components/StatusBanner';
import { speakHindi } from '../../lib/speech';
import type {
  ConfirmBillResult,
  Customer,
  Item,
  PaymentMethod,
} from '../../types/database';
import { useAudioRecorder } from '../voice/useAudioRecorder';
import { transcribeShopAudio } from '../voice/whisperService';
import { extractEntryFromTranscript } from '../voice/extractService';
import {
  appendExtractionToBulkLines,
  calculateConfirmedBulkTotal,
  confirmBulkBill,
  createBulkLineFromItem,
  fetchPendingBulkDraft,
  getBulkLineFlags,
  hasBulkLineProblems,
  isBulkFinishPhrase,
  saveBulkDraftToStaging,
  updateBulkStagingStatus,
  type BulkLine,
  type PendingBulkDraft,
} from './bulkModeService';
import { classifyVoiceReply } from './normalModeService';

interface BulkModePanelProps {
  shopId: string;
  items: Item[];
  customers: Customer[];
  isOnline: boolean;
  onBillConfirmed: (result: ConfirmBillResult) => void;
}

export function BulkModePanel({
  shopId,
  items,
  customers,
  isOnline,
  onBillConfirmed,
}: BulkModePanelProps) {
  const [billActive, setBillActive] = useState(false);
  const [step, setStep] = useState<'collecting' | 'payment'>('collecting');
  const [lines, setLines] = useState<BulkLine[]>([]);
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash');
  const [customerId, setCustomerId] = useState<string>('');
  const [stagingId, setStagingId] = useState<string | null>(null);
  const [pendingDraft, setPendingDraft] = useState<PendingBulkDraft | null>(null);
  const [idempotencyKey, setIdempotencyKey] = useState(() => crypto.randomUUID());

  const [voiceStage, setVoiceStage] = useState<'idle' | 'transcribing' | 'extracting'>('idle');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastHeard, setLastHeard] = useState<string | null>(null);

  const {
    status: recStatus,
    error: recError,
    recordedAudio,
    startRecording,
    stopRecording,
  } = useAudioRecorder();
  const pendingAudioRef = useRef(false);

  // Load any saved pending bulk draft from staging_entries on mount
  useEffect(() => {
    let active = true;
    const loadDraft = async () => {
      const draft = await fetchPendingBulkDraft(shopId, items);
      if (active && draft && draft.lines.length > 0) {
        setPendingDraft(draft);
      }
    };
    void loadDraft();
    return () => {
      active = false;
    };
  }, [items, shopId]);

  const confirmedCount = useMemo(
    () => lines.filter((l) => l.confirmed).length,
    [lines],
  );
  const confirmedTotal = useMemo(
    () => calculateConfirmedBulkTotal(lines),
    [lines],
  );

  const persistDraft = useCallback(
    async (
      nextLines: BulkLine[],
      nextPayment = paymentMethod,
      nextCustomer = customerId || null,
      transcript?: string,
    ) => {
      if (nextLines.length === 0) return;
      try {
        const nextStagingId = await saveBulkDraftToStaging({
          shopId,
          stagingId,
          lines: nextLines,
          paymentMethod: nextPayment,
          customerId: nextCustomer,
          lastTranscript: transcript,
        });
        setStagingId(nextStagingId);
      } catch {
        // Non-blocking draft persistence warning handled silently during rapid entry
      }
    },
    [customerId, paymentMethod, shopId, stagingId],
  );

  const handleStartNewBill = () => {
    setBillActive(true);
    setStep('collecting');
    setLines([]);
    setEditingKey(null);
    setPaymentMethod('cash');
    setCustomerId('');
    setStagingId(null);
    setPendingDraft(null);
    setIdempotencyKey(crypto.randomUUID());
    setError(null);
    setLastHeard(null);
  };

  const handleResumeDraft = () => {
    if (!pendingDraft) return;
    setBillActive(true);
    setStep('collecting');
    setLines(pendingDraft.lines);
    setPaymentMethod(pendingDraft.paymentMethod);
    setCustomerId(pendingDraft.customerId ?? '');
    setStagingId(pendingDraft.stagingId);
    setPendingDraft(null);
    setIdempotencyKey(crypto.randomUUID());
    setError(null);
  };

  useEffect(() => {
    if (!pendingAudioRef.current || !recordedAudio) return;
    pendingAudioRef.current = false;

    let active = true;
    const processBulkClip = async () => {
      setVoiceStage('transcribing');
      setError(null);
      try {
        const transcribed = await transcribeShopAudio({
          shopId,
          audioBlob: recordedAudio.blob,
          mimeType: recordedAudio.mimeType,
        });
        if (!active) return;

        const transcript = transcribed.transcript.trim();
        setLastHeard(transcript);
        if (!transcript) {
          setVoiceStage('idle');
          return;
        }

        if (isBulkFinishPhrase(transcript)) {
          setStep('payment');
          speakHindi(`पक्के किए गए सामान का कुल ${calculateConfirmedBulkTotal(lines)} रुपये है। भुगतान चुनें।`);
          setVoiceStage('idle');
          return;
        }

        // Voice "haan" confirms the next unconfirmed line without a missing item
        if (classifyVoiceReply(transcript) === 'confirm') {
          const nextIdx = lines.findIndex((l) => !l.confirmed && Boolean(l.matchedItem));
          if (nextIdx !== -1) {
            const updated = lines.map((l, idx) =>
              idx === nextIdx ? { ...l, confirmed: true } : l,
            );
            setLines(updated);
            speakHindi(`${updated[nextIdx].matchedItem?.name ?? updated[nextIdx].spokenName} पक्का हुआ`);
            void persistDraft(updated, paymentMethod, customerId || null, transcript);
            setVoiceStage('idle');
            return;
          }
        }

        setVoiceStage('extracting');
        const extracted = await extractEntryFromTranscript({
          shopId,
          transcript,
        });
        if (!active) return;

        if (extracted.extraction.items.length === 0) {
          setError('कोई सामान समझ नहीं आया — कृपया सामान और मात्रा बोलें।');
          setVoiceStage('idle');
          return;
        }

        const nextLines = appendExtractionToBulkLines(
          lines,
          extracted.extraction,
          items,
        );
        setLines(nextLines);
        void persistDraft(nextLines, paymentMethod, customerId || null, transcript);
      } catch (err) {
        if (!active) return;
        setError(
          err instanceof Error ? err.message : 'आवाज़ प्रोसेस नहीं हो सकी',
        );
      } finally {
        if (active) setVoiceStage('idle');
      }
    };

    void processBulkClip();
    return () => {
      active = false;
    };
  }, [customerId, items, lines, paymentMethod, persistDraft, recordedAudio, shopId]);

  const handleMicPress = () => {
    if (voiceStage !== 'idle' || submitting) return;
    if (recStatus === 'recording') {
      pendingAudioRef.current = true;
      stopRecording();
      return;
    }
    pendingAudioRef.current = false;
    setError(null);
    void startRecording();
  };

  const toggleConfirmLine = (key: string) => {
    const next = lines.map((line) => {
      if (line.key !== key) return line;
      if (!line.matchedItem) {
        setError(`"${line.spokenName}" के लिए पहले सूची से सही सामान चुनें।`);
        return line;
      }
      return { ...line, confirmed: !line.confirmed };
    });
    setLines(next);
    void persistDraft(next);
  };

  const updateLine = (key: string, patch: Partial<BulkLine>) => {
    const next = lines.map((line) =>
      line.key === key ? { ...line, ...patch } : line,
    );
    setLines(next);
    void persistDraft(next);
  };

  const removeLine = (key: string) => {
    const next = lines.filter((line) => line.key !== key);
    setLines(next);
    void persistDraft(next);
  };

  const handleDiscard = async () => {
    if (stagingId) {
      try {
        await updateBulkStagingStatus(shopId, stagingId, 'rejected');
      } catch {
        // Ignore cleanup errors on discard
      }
    }
    setBillActive(false);
    setLines([]);
    setStagingId(null);
  };

  const handleSaveDraftAndPause = async () => {
    await persistDraft(lines, paymentMethod, customerId || null, lastHeard ?? undefined);
    setBillActive(false);
    const saved = await fetchPendingBulkDraft(shopId, items);
    setPendingDraft(saved);
  };

  const handleConfirmFinalBill = async () => {
    setError(null);
    setSubmitting(true);
    try {
      const result = await confirmBulkBill({
        shopId,
        customerId: customerId || null,
        paymentMethod,
        lines,
        idempotencyKey,
      });

      if (stagingId) {
        await updateBulkStagingStatus(shopId, stagingId, 'confirmed');
      }

      speakHindi(`थोक बिल सेव हो गया। कुल ${result.total} रुपये।`);
      setBillActive(false);
      setLines([]);
      setStagingId(null);
      setPendingDraft(null);
      onBillConfirmed(result);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'थोक बिल सेव नहीं हो सका',
      );
    } finally {
      setSubmitting(false);
    }
  };

  if (!billActive) {
    return (
      <section
        aria-label="Bulk Mode Start"
        className="space-y-3 rounded-3xl border-2 border-stone-200 bg-white p-5 shadow-sm"
      >
        <div className="flex items-center gap-2.5">
          <Layers className="h-6 w-6 text-teal-700" aria-hidden="true" />
          <div>
            <h2 className="text-lg font-extrabold text-stone-900">
              थोक बिल मोड (Bulk Mode · 10+ सामान)
            </h2>
            <p className="text-sm font-medium text-stone-600">
              लगातार सामान बोलें, हर लाइन अलग से पक्का करें।
            </p>
          </div>
        </div>

        {pendingDraft ? (
          <div className="rounded-2xl border-2 border-amber-300 bg-amber-50 p-4">
            <p className="text-sm font-extrabold text-amber-950">
              अधूरा ड्राफ्ट मिला ({pendingDraft.lines.length} सामान)
            </p>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <Button variant="outline" onClick={() => void handleDiscard()}>
                हटाएं
              </Button>
              <Button onClick={handleResumeDraft}>ड्राफ्ट खोलें</Button>
            </div>
          </div>
        ) : null}

        <Button
          onClick={handleStartNewBill}
          icon={<Layers className="h-5 w-5" aria-hidden="true" />}
        >
          थोक बिल शुरू करें (Start Bulk Bill)
        </Button>
      </section>
    );
  }

  return (
    <section
      aria-label="Active Bulk Bill"
      className="space-y-4 rounded-3xl border-2 border-teal-500 bg-white p-5 shadow-md"
    >
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-extrabold text-stone-900">
            थोक बिल ({confirmedCount}/{lines.length} पक्का)
          </h2>
          <p className="text-xs font-bold text-teal-800">
            पक्का कुल: ₹{confirmedTotal}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void handleSaveDraftAndPause()}
          className="min-h-10 rounded-xl border border-stone-300 px-3 py-1.5 text-xs font-extrabold text-stone-700 hover:bg-stone-100"
        >
          ड्राफ्ट रोकें
        </button>
      </div>

      {error || recError ? (
        <StatusBanner
          tone="error"
          title="त्रुटि"
          message={error ?? recError ?? ''}
        />
      ) : null}

      {lastHeard ? (
        <p className="rounded-xl bg-stone-100 px-3 py-2 text-xs font-bold text-stone-700">
          सुना: “{lastHeard}”
        </p>
      ) : null}

      {step === 'collecting' ? (
        <>
          <div className="flex flex-col items-center rounded-2xl bg-stone-50 p-4 text-center">
            <button
              type="button"
              onClick={handleMicPress}
              disabled={!isOnline || voiceStage !== 'idle'}
              aria-label={
                recStatus === 'recording'
                  ? 'बोलना रोकें (Stop Bulk Mic)'
                  : 'सामान बोलें (Speak Bulk Items)'
              }
              className={`flex h-24 w-24 items-center justify-center rounded-full border-4 text-white shadow-md transition-transform active:scale-95 disabled:opacity-55 ${
                recStatus === 'recording'
                  ? 'animate-pulse border-red-200 bg-red-600'
                  : 'border-teal-200 bg-teal-700'
              }`}
            >
              {voiceStage !== 'idle' ? (
                <span className="h-9 w-9 animate-spin rounded-full border-4 border-white border-t-transparent" />
              ) : recStatus === 'recording' ? (
                <Square className="h-9 w-9 fill-current" aria-hidden="true" />
              ) : (
                <Mic className="h-10 w-10" aria-hidden="true" />
              )}
            </button>
            <p className="mt-2 text-sm font-extrabold text-stone-900">
              {recStatus === 'recording'
                ? 'बोलते जाएं... रोकने के लिए दबाएं'
                : voiceStage === 'transcribing'
                  ? 'लिखा जा रहा है...'
                  : voiceStage === 'extracting'
                    ? 'सामान जोड़ रहे हैं...'
                    : 'बोलें: "चावल 2 किलो... तेल 1 लीटर..." या "हाँ" / "बस"'}
            </p>
          </div>

          {/* Running Product List with Individual Confirm + Edit */}
          {lines.length > 0 ? (
            <ul className="space-y-2.5" aria-label="Bulk Bill Running List">
              {lines.map((line) => {
                const flags = getBulkLineFlags(line);
                const problem = hasBulkLineProblems(line);
                const isEditing = editingKey === line.key;
                const lineTotal = Number((line.quantity * line.unitPrice).toFixed(2));

                return (
                  <li
                    key={line.key}
                    className={`rounded-2xl border-2 p-3.5 ${
                      line.confirmed
                        ? 'border-emerald-400 bg-emerald-50/50'
                        : problem
                          ? 'border-amber-400 bg-amber-50'
                          : 'border-stone-200 bg-white'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-base font-extrabold text-stone-900">
                          {line.matchedItem?.name ?? line.spokenName}
                        </p>
                        <p className="text-xs font-bold text-stone-600">
                          {line.quantity} {line.unit} × ₹{line.unitPrice} ={' '}
                          <span className="text-stone-900">₹{lineTotal}</span>
                        </p>
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            setEditingKey(isEditing ? null : line.key)
                          }
                          aria-label={`${line.matchedItem?.name ?? line.spokenName} बदलें`}
                          className="min-h-10 rounded-xl border border-stone-300 bg-white p-2 text-stone-700 hover:bg-stone-100"
                        >
                          <Edit3 className="h-4 w-4" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => removeLine(line.key)}
                          aria-label={`${line.matchedItem?.name ?? line.spokenName} हटाएं`}
                          className="min-h-10 rounded-xl border border-stone-300 bg-white p-2 text-red-700 hover:bg-red-50"
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleConfirmLine(line.key)}
                          aria-label={`${line.matchedItem?.name ?? line.spokenName} ${
                            line.confirmed ? 'पक्का है' : 'पक्का करें'
                          }`}
                          className={`inline-flex min-h-10 items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-extrabold ${
                            line.confirmed
                              ? 'bg-emerald-700 text-white'
                              : 'bg-teal-700 text-white hover:bg-teal-800'
                          }`}
                        >
                          {line.confirmed ? (
                            <>
                              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                              पक्का
                            </>
                          ) : (
                            <>
                              <Check className="h-4 w-4" aria-hidden="true" />
                              पक्का करें
                            </>
                          )}
                        </button>
                      </div>
                    </div>

                    {problem ? (
                      <div className="mt-2 flex flex-wrap gap-1.5 text-xs font-extrabold text-amber-900">
                        {flags.unmatchedItem ? (
                          <span className="inline-flex items-center gap-1 rounded-lg bg-amber-200 px-2 py-0.5">
                            <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                            सामान सूची में नहीं मिला
                          </span>
                        ) : null}
                        {flags.belowCost && line.matchedItem ? (
                          <span className="inline-flex items-center gap-1 rounded-lg bg-red-200 px-2 py-0.5 text-red-900">
                            खरीद भाव ₹{line.matchedItem.cost_price} से कम
                          </span>
                        ) : null}
                        {flags.negativeStock ? (
                          <span className="inline-flex items-center gap-1 rounded-lg bg-amber-200 px-2 py-0.5">
                            नेगेटिव स्टॉक चेतावनी
                          </span>
                        ) : null}
                        {flags.lowConfidence && !flags.unmatchedItem ? (
                          <span className="inline-flex items-center gap-1 rounded-lg bg-amber-200 px-2 py-0.5">
                            मात्रा/भाव जांचें
                          </span>
                        ) : null}
                      </div>
                    ) : null}

                    {isEditing ? (
                      <div className="mt-3 space-y-2 border-t border-stone-200 pt-2.5">
                        <select
                          aria-label="सामान चुनें"
                          value={line.matchedItem?.id ?? ''}
                          onChange={(e) => {
                            const chosen =
                              items.find((i) => i.id === e.target.value) ?? null;
                            updateLine(line.key, {
                              matchedItem: chosen,
                              unit: chosen?.unit ?? line.unit,
                              unitPrice: chosen ? chosen.selling_price : line.unitPrice,
                              lowConfidence: !chosen,
                            });
                          }}
                          className="min-h-10 w-full rounded-xl border border-stone-300 bg-white px-2.5 text-sm font-bold"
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
                            value={line.quantity}
                            onChange={(e) =>
                              updateLine(line.key, {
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
                            value={line.unitPrice}
                            onChange={(e) => {
                              const nextPrice = Number(e.target.value) || 0;
                              updateLine(line.key, {
                                unitPrice: nextPrice,
                                priceOverridden: line.matchedItem
                                  ? nextPrice !== line.matchedItem.selling_price
                                  : true,
                              });
                            }}
                            className="min-h-10 rounded-xl border border-stone-300 px-2.5 text-sm font-bold"
                          />
                        </div>
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          ) : null}

          {/* Quick tap add inside Bulk Mode */}
          {items.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {items.slice(0, 8).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    const next = [...lines, createBulkLineFromItem(item)];
                    setLines(next);
                    void persistDraft(next);
                  }}
                  className="min-h-10 rounded-xl border border-stone-300 bg-stone-50 px-2.5 py-1 text-xs font-extrabold text-stone-800 hover:bg-teal-50"
                >
                  + {item.name}
                </button>
              ))}
            </div>
          ) : null}

          <div className="grid grid-cols-2 gap-3 pt-1">
            <Button
              variant="outline"
              onClick={() => void handleDiscard()}
              icon={<X className="h-5 w-5" aria-hidden="true" />}
            >
              रद्द करें
            </Button>
            <Button
              disabled={confirmedCount === 0}
              onClick={() => setStep('payment')}
              icon={<Check className="h-5 w-5" aria-hidden="true" />}
            >
              पूरा करें (Finish)
            </Button>
          </div>
        </>
      ) : (
        <div className="space-y-4">
          {lines.length > confirmedCount ? (
            <StatusBanner
              tone="warning"
              title={`${lines.length - confirmedCount} सामान पक्के नहीं हैं`}
              message="केवल हरे टिक (पक्का) वाले सामान ही बिल में जुड़ेंगे।"
            />
          ) : null}

          <div className="rounded-2xl bg-teal-900 p-4 text-center text-white">
            <p className="text-xs font-bold uppercase text-teal-200">
              पक्के {confirmedCount} सामान का कुल बिल
            </p>
            <p className="text-3xl font-extrabold">₹{confirmedTotal}</p>
          </div>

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
                className={`min-h-12 rounded-2xl border-2 px-2 py-2 text-sm font-extrabold ${
                  paymentMethod === method
                    ? 'border-teal-700 bg-teal-700 text-white'
                    : 'border-stone-300 bg-white text-stone-800'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div>
            <label
              htmlFor="bulk-customer"
              className="mb-1 block text-sm font-bold text-stone-700"
            >
              ग्राहक {paymentMethod === 'udhaar' ? '(उधार के लिए ज़रूरी)' : '(वैकल्पिक)'}
            </label>
            <select
              id="bulk-customer"
              value={customerId}
              onChange={(e) => setCustomerId(e.target.value)}
              className="min-h-12 w-full rounded-2xl border-2 border-stone-300 bg-white px-3.5 py-2 text-base font-bold"
            >
              <option value="">Walk-in ग्राहक</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} (बाकी ₹{c.balance})
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <Button
              variant="outline"
              disabled={submitting}
              onClick={() => setStep('collecting')}
            >
              ← वापस जाएं
            </Button>
            <Button
              loading={submitting}
              onClick={() => void handleConfirmFinalBill()}
              icon={<Check className="h-5 w-5" aria-hidden="true" />}
            >
              बिल सेव करें
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}
