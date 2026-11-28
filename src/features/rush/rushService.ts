import { getSupabaseClient, VOICE_AUDIO_BUCKET } from '../../lib/supabase';
import type {
  Customer,
  ExtractionResult,
  Item,
  PaymentMethod,
  StagingEntry,
} from '../../types/database';
import { buildVoiceAudioPath } from '../auth/authService';
import {
  confirmUdhaarGiven,
  confirmUdhaarReceived,
  findMatchingCustomers,
} from '../customers/customerService';
import {
  confirmVoicePurchase,
  createStockDraftFromExtraction,
  findMatchingItem,
} from '../inventory/inventoryService';
import {
  confirmNormalBill,
  confirmNormalExpense,
  evaluateLineSafetyFlags,
  type SaleDraftLine,
} from '../sales/normalModeService';
import { extractEntryFromTranscript } from '../voice/extractService';
import { getExtensionForMimeType } from '../voice/useAudioRecorder';
import { transcribeShopAudio } from '../voice/whisperService';
import { enqueueOfflineAudio } from '../offline/offlineQueueStore';
import {
  deleteLocalRushAudio,
  getLocalRushAudio,
  saveLocalRushAudio,
} from './rushAudioStore';

export interface RushStagingEntry extends StagingEntry {
  parsed_json: ExtractionResult | null;
}

export interface RushReviewOverrides {
  itemId?: string | null;
  quantity?: number;
  unitPrice?: number;
  paymentMethod?: PaymentMethod;
  customerId?: string | null;
  amount?: number;
}

export function computeRushEntryFlags(
  extraction: ExtractionResult,
  items: Item[],
  customers: Customer[],
): string[] {
  const flags: string[] = [];

  if (extraction.confidence < 0.75) {
    flags.push('low_confidence');
  }

  if (extraction.needs_clarification) {
    flags.push('needs_clarification');
  }

  if (extraction.intent === 'sale') {
    if (extraction.items.length === 0 && extraction.payment_method !== 'udhaar') {
      flags.push('missing_items');
    }

    for (const extractedItem of extraction.items) {
      const matched = findMatchingItem(items, extractedItem.name);
      if (!matched) {
        flags.push('unclear_item');
        continue;
      }

      const qty = extractedItem.quantity > 0 ? extractedItem.quantity : 1;
      const unitPrice = extractedItem.price_override ?? matched.selling_price;
      const line: SaleDraftLine = {
        key: matched.id,
        spokenName: extractedItem.name,
        matchedItem: matched,
        quantity: qty,
        unit: matched.unit,
        unitPrice,
        priceOverridden: unitPrice !== matched.selling_price,
      };
      const safety = evaluateLineSafetyFlags(line);
      if (safety.belowCost) flags.push('price_below_cost');
      if (safety.negativeStock) flags.push('negative_stock');
      if (safety.unusualAmount) flags.push('unusual_amount');
    }

    if (extraction.payment_method === 'udhaar') {
      const matches = findMatchingCustomers(customers, extraction.customer_name);
      if (matches.length !== 1) {
        flags.push('ambiguous_customer');
      }
    }
  } else if (extraction.intent === 'udhaar_received') {
    if (extraction.amount === null || extraction.amount <= 0) {
      flags.push('unclear_amount');
    }
    const matches = findMatchingCustomers(customers, extraction.customer_name);
    if (matches.length !== 1) {
      flags.push('ambiguous_customer');
    }
  } else if (extraction.intent === 'expense') {
    if (extraction.amount === null || extraction.amount <= 0) {
      flags.push('unclear_amount');
    }
  } else if (extraction.intent === 'query') {
    flags.push('voice_query_in_rush');
  }

  return Array.from(new Set(flags));
}

export function normalizeRushExtraction(
  extraction: ExtractionResult,
): ExtractionResult {
  if (extraction.intent !== 'sale') return extraction;

  return {
    ...extraction,
    // Rush defaults: cash unless udhaar/upi explicitly detected, quantity >= 1
    payment_method: extraction.payment_method ?? 'cash',
    items: extraction.items.map((item) => ({
      ...item,
      quantity: item.quantity > 0 ? item.quantity : 1,
    })),
  };
}

export function isHighConfidenceRushEntry(entry: RushStagingEntry): boolean {
  if (!entry.parsed_json) return false;
  if (entry.confidence === null || entry.confidence < 0.8) return false;
  if (entry.flags.length > 0) return false;
  if (entry.parsed_json.needs_clarification) return false;
  return entry.parsed_json.intent !== 'query';
}

export function sortRushEntriesForReview(
  entries: RushStagingEntry[],
): RushStagingEntry[] {
  return [...entries].sort((a, b) => {
    const confA = a.confidence ?? -1;
    const confB = b.confidence ?? -1;
    if (confA !== confB) return confA - confB;
    return a.recorded_at.localeCompare(b.recorded_at);
  });
}

export function estimateRushEntryAmount(
  entry: RushStagingEntry,
  items: Item[],
): number {
  const parsed = entry.parsed_json;
  if (!parsed || parsed.intent !== 'sale') return 0;

  if (parsed.items.length > 0) {
    let total = 0;
    for (const line of parsed.items) {
      const matched = findMatchingItem(items, line.name);
      const qty = line.quantity > 0 ? line.quantity : 1;
      const price = line.price_override ?? matched?.selling_price ?? line.selling_price ?? 0;
      total += qty * price;
    }
    return Number(total.toFixed(2));
  }

  return parsed.amount ?? 0;
}

export function calculatePendingRushSummary(
  entries: RushStagingEntry[],
  items: Item[],
): { count: number; estimatedSales: number } {
  const pending = entries.filter((e) => e.status === 'pending');
  const estimatedSales = Number(
    pending
      .reduce((sum, entry) => sum + estimateRushEntryAmount(entry, items), 0)
      .toFixed(2),
  );
  return {
    count: pending.length,
    estimatedSales,
  };
}

export async function fetchPendingRushEntries(
  shopId: string,
): Promise<RushStagingEntry[]> {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase
    .from('staging_entries')
    .select(
      'id, shop_id, mode, audio_path, recorded_at, transcript, parsed_json, confidence, flags, status, created_at',
    )
    .eq('shop_id', shopId)
    .eq('mode', 'rush')
    .eq('status', 'pending')
    .order('recorded_at', { ascending: true });

  if (error) throw new Error(`रिव्यू क्यू लोड नहीं हुआ: ${error.message}`);

  const rows = ((data ?? []) as RushStagingEntry[]).map((row) => ({
    ...row,
    confidence: row.confidence !== null ? Number(row.confidence) : null,
  }));

  return sortRushEntriesForReview(rows);
}

export async function processRushEntryInBackground(input: {
  shopId: string;
  stagingId: string;
  audioBlob: Blob;
  mimeType: string;
  audioPath: string;
  items: Item[];
  customers: Customer[];
}): Promise<RushStagingEntry> {
  const supabase = getSupabaseClient();

  // Upload raw audio to private voice-audio bucket
  const { error: uploadError } = await supabase.storage
    .from(VOICE_AUDIO_BUCKET)
    .upload(input.audioPath, input.audioBlob, {
      contentType: input.mimeType || 'audio/webm',
      upsert: true,
    });

  if (uploadError) {
    throw new Error(uploadError.message);
  }

  const transcribed = await transcribeShopAudio({
    shopId: input.shopId,
    audioBlob: input.audioBlob,
    mimeType: input.mimeType,
    uploadToBucket: false,
  });

  const transcript = transcribed.transcript.trim();
  if (!transcript) {
    const { data, error } = await supabase
      .from('staging_entries')
      .update({
        transcript: '',
        confidence: 0.1,
        flags: ['empty_transcript'],
      })
      .eq('id', input.stagingId)
      .eq('shop_id', input.shopId)
      .select()
      .single();

    if (error) throw error;
    return data as RushStagingEntry;
  }

  const extracted = await extractEntryFromTranscript({
    shopId: input.shopId,
    transcript,
  });

  const normalized = normalizeRushExtraction(extracted.extraction);
  const flags = computeRushEntryFlags(normalized, input.items, input.customers);

  const { data, error } = await supabase
    .from('staging_entries')
    .update({
      transcript,
      parsed_json: normalized,
      confidence: normalized.confidence,
      flags,
    })
    .eq('id', input.stagingId)
    .eq('shop_id', input.shopId)
    .select()
    .single();

  if (error) throw error;
  return {
    ...(data as RushStagingEntry),
    confidence: data.confidence !== null ? Number(data.confidence) : null,
  };
}

export async function captureRushEntry(input: {
  shopId: string;
  audioBlob: Blob;
  mimeType: string;
  recordedAt?: string;
  items: Item[];
  customers: Customer[];
  onBackgroundUpdated?: () => void;
}): Promise<RushStagingEntry> {
  const recordedAt = input.recordedAt ?? new Date().toISOString();
  const ext = getExtensionForMimeType(input.mimeType);
  const fileName = `rush-${Date.now()}-${crypto.randomUUID().slice(0, 8)}.${ext}`;
  const audioPath = buildVoiceAudioPath(input.shopId, fileName);

  // When offline, persist audio + timestamp locally in IndexedDB queue and sync later
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    const queued = await enqueueOfflineAudio({
      shopId: input.shopId,
      mode: 'rush',
      audioBlob: input.audioBlob,
      mimeType: input.mimeType,
      recordedAt,
    });
    return {
      id: queued.id,
      shop_id: input.shopId,
      mode: 'rush',
      audio_path: null,
      recorded_at: recordedAt,
      transcript: null,
      parsed_json: null,
      confidence: null,
      flags: ['offline_queued'],
      status: 'pending',
      created_at: recordedAt,
    };
  }

  const supabase = getSupabaseClient();
  const { data, error } = await supabase
    .from('staging_entries')
    .insert({
      shop_id: input.shopId,
      mode: 'rush',
      audio_path: audioPath,
      recorded_at: recordedAt,
      transcript: null,
      parsed_json: null,
      confidence: null,
      flags: ['processing'],
      status: 'pending',
    })
    .select()
    .single();

  if (error) {
    throw new Error(`रश एंट्री सेव नहीं हुई: ${error.message}`);
  }

  const created = data as RushStagingEntry;

  // Save raw audio + timestamp locally at once so replay works immediately
  await saveLocalRushAudio({
    id: created.id,
    shopId: input.shopId,
    blob: input.audioBlob,
    mimeType: input.mimeType,
    recordedAt,
  });

  // Run transcription & extraction in background when online
  if (typeof navigator === 'undefined' || navigator.onLine) {
    void processRushEntryInBackground({
      shopId: input.shopId,
      stagingId: created.id,
      audioBlob: input.audioBlob,
      mimeType: input.mimeType,
      audioPath,
      items: input.items,
      customers: input.customers,
    })
      .then(() => {
        input.onBackgroundUpdated?.();
      })
      .catch(async () => {
        await supabase
          .from('staging_entries')
          .update({
            confidence: 0.1,
            flags: ['background_processing_failed'],
          })
          .eq('id', created.id)
          .eq('shop_id', input.shopId);
        input.onBackgroundUpdated?.();
      });
  }

  return created;
}

export async function getRushAudioPlayableUrl(
  entry: RushStagingEntry,
): Promise<string | null> {
  const local = await getLocalRushAudio(entry.id);
  if (local) {
    return URL.createObjectURL(local.blob);
  }

  if (!entry.audio_path) return null;
  const supabase = getSupabaseClient();
  const { data, error } = await supabase.storage
    .from(VOICE_AUDIO_BUCKET)
    .createSignedUrl(entry.audio_path, 300);

  if (error || !data?.signedUrl) return null;
  return data.signedUrl;
}

export async function confirmRushEntry(input: {
  shopId: string;
  entry: RushStagingEntry;
  items: Item[];
  customers: Customer[];
  overrides?: RushReviewOverrides;
  idempotencyKey?: string;
}): Promise<void> {
  const parsed = input.entry.parsed_json;
  if (!parsed) {
    throw new Error('यह एंट्री अभी प्रोसेस हो रही है या पार्स नहीं हुई है');
  }

  const idempotencyKey = input.idempotencyKey ?? crypto.randomUUID();
  const overrides = input.overrides;

  if (parsed.intent === 'sale') {
    const paymentMethod: PaymentMethod =
      overrides?.paymentMethod ?? parsed.payment_method ?? 'cash';

    const matchedCustomers = findMatchingCustomers(
      input.customers,
      parsed.customer_name,
    );
    const resolvedCustomerId =
      overrides?.customerId !== undefined
        ? overrides.customerId
        : matchedCustomers.length === 1
          ? matchedCustomers[0].id
          : null;

    if (parsed.items.length === 0 && paymentMethod === 'udhaar') {
      if (!resolvedCustomerId) {
        throw new Error('उधार एंट्री के लिए ग्राहक चुनना ज़रूरी है');
      }
      const amt = overrides?.amount ?? parsed.amount ?? 0;
      await confirmUdhaarGiven({
        shopId: input.shopId,
        customerId: resolvedCustomerId,
        amount: amt,
        idempotencyKey,
      });
    } else {
      const lines: SaleDraftLine[] = parsed.items.map((rawItem, idx) => {
        const matched =
          idx === 0 && overrides?.itemId
            ? input.items.find((i) => i.id === overrides.itemId) ?? null
            : findMatchingItem(input.items, rawItem.name);

        const quantity =
          idx === 0 && overrides?.quantity !== undefined
            ? overrides.quantity
            : rawItem.quantity > 0
              ? rawItem.quantity
              : 1;

        const unitPrice =
          idx === 0 && overrides?.unitPrice !== undefined
            ? overrides.unitPrice
            : rawItem.price_override ?? matched?.selling_price ?? 0;

        return {
          key: `${input.entry.id}-${idx}`,
          spokenName: rawItem.name,
          matchedItem: matched,
          quantity,
          unit: matched?.unit ?? (rawItem.unit || 'piece'),
          unitPrice,
          priceOverridden: matched ? unitPrice !== matched.selling_price : true,
        };
      });

      if (lines.length === 0) {
        throw new Error('बिल में कम से कम एक सामान होना चाहिए');
      }

      await confirmNormalBill({
        shopId: input.shopId,
        customerId: resolvedCustomerId,
        paymentMethod,
        lines,
        idempotencyKey,
        mode: 'rush',
      });
    }
  } else if (parsed.intent === 'udhaar_received') {
    const matchedCustomers = findMatchingCustomers(
      input.customers,
      parsed.customer_name,
    );
    const resolvedCustomerId =
      overrides?.customerId ??
      (matchedCustomers.length === 1 ? matchedCustomers[0].id : null);
    if (!resolvedCustomerId) {
      throw new Error('ग्राहक चुनना ज़रूरी है');
    }
    await confirmUdhaarReceived({
      shopId: input.shopId,
      customerId: resolvedCustomerId,
      amount: overrides?.amount ?? parsed.amount ?? 0,
      idempotencyKey,
    });
  } else if (parsed.intent === 'expense') {
    await confirmNormalExpense({
      shopId: input.shopId,
      amount: overrides?.amount ?? parsed.amount ?? 0,
      category: parsed.items[0]?.name || 'rush_expense',
      idempotencyKey,
    });
  } else if (parsed.intent === 'add_stock') {
    const draft = createStockDraftFromExtraction(parsed, input.items);
    if (!draft) {
      throw new Error('स्टॉक सामान की जानकारी अधूरी है');
    }
    await confirmVoicePurchase({
      shopId: input.shopId,
      matchedItem: draft.matchedItem,
      name: draft.name,
      unit: draft.unit,
      quantity: overrides?.quantity ?? draft.quantity,
      costPrice: draft.costPrice,
      sellingPrice: draft.sellingPrice,
      updateCostPrice: false,
      idempotencyKey,
    });
  } else {
    throw new Error('रिव्यू क्यू में सवाल (query) पक्के नहीं किए जा सकते — कृपया हटाएं');
  }

  const supabase = getSupabaseClient();
  const { error } = await supabase
    .from('staging_entries')
    .update({ status: 'confirmed' })
    .eq('id', input.entry.id)
    .eq('shop_id', input.shopId);

  if (error) {
    throw new Error(`स्टेजिंग स्टेटस अपडेट नहीं हुआ: ${error.message}`);
  }

  await deleteLocalRushAudio(input.entry.id);
}

export async function rejectRushEntry(
  shopId: string,
  entry: RushStagingEntry,
): Promise<void> {
  const supabase = getSupabaseClient();
  const { error } = await supabase
    .from('staging_entries')
    .delete()
    .eq('id', entry.id)
    .eq('shop_id', shopId);

  if (error) {
    throw new Error(`एंट्री हटायी नहीं जा सकी: ${error.message}`);
  }

  if (entry.audio_path) {
    await supabase.storage.from(VOICE_AUDIO_BUCKET).remove([entry.audio_path]);
  }
  await deleteLocalRushAudio(entry.id);
}
