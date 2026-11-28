import { getSupabaseClient } from '../../lib/supabase';
import type {
  BillLineInput,
  BulkStagingDraftPayload,
  ConfirmBillResult,
  ExtractionResult,
  Item,
  PaymentMethod,
  StagingEntry,
} from '../../types/database';
import { findMatchingItem } from '../inventory/inventoryService';
import {
  evaluateLineSafetyFlags,
  type LineSafetyFlags,
  type SaleDraftLine,
} from './normalModeService';

export interface BulkLine extends SaleDraftLine {
  confirmed: boolean;
  lowConfidence: boolean;
}

export interface PendingBulkDraft {
  stagingId: string;
  lines: BulkLine[];
  paymentMethod: PaymentMethod;
  customerId: string | null;
  recordedAt: string;
}

const FINISH_PHRASES = [
  'bas',
  'बस',
  'finish',
  'done',
  'ho gaya',
  'हो गया',
  'bill banao',
  'बिल बनाओ',
  'total',
  'टोटल',
];

export function isBulkFinishPhrase(transcript: string): boolean {
  const normalized = transcript
    .trim()
    .toLowerCase()
    .replace(/[।.,!?]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!normalized) return false;
  return FINISH_PHRASES.some(
    (phrase) => normalized === phrase || normalized.startsWith(`${phrase} `),
  );
}

export function getBulkLineFlags(line: BulkLine): LineSafetyFlags & { lowConfidence: boolean } {
  return {
    ...evaluateLineSafetyFlags(line),
    lowConfidence: line.lowConfidence,
  };
}

export function hasBulkLineProblems(line: BulkLine): boolean {
  const flags = getBulkLineFlags(line);
  return (
    flags.unmatchedItem ||
    flags.belowCost ||
    flags.negativeStock ||
    flags.unusualAmount ||
    flags.lowConfidence
  );
}

export function appendExtractionToBulkLines(
  existingLines: BulkLine[],
  extraction: ExtractionResult,
  items: Item[],
): BulkLine[] {
  const lowConfidence =
    extraction.confidence < 0.7 || Boolean(extraction.needs_clarification);

  const incoming: BulkLine[] = extraction.items.map((item, idx) => {
    const matchedItem = findMatchingItem(items, item.name);
    const quantity = item.quantity > 0 ? item.quantity : 1;

    let unitPrice = matchedItem?.selling_price ?? item.selling_price ?? 0;
    let priceOverridden = false;

    if (item.price_override !== null && Number.isFinite(item.price_override)) {
      unitPrice = item.price_override;
      priceOverridden = matchedItem
        ? unitPrice !== matchedItem.selling_price
        : true;
    } else if (
      extraction.items.length === 1 &&
      extraction.amount !== null &&
      extraction.amount >= 0 &&
      matchedItem
    ) {
      const expected = Number((quantity * matchedItem.selling_price).toFixed(2));
      if (Math.abs(extraction.amount - expected) >= 0.5) {
        unitPrice = Number((extraction.amount / quantity).toFixed(2));
        priceOverridden = unitPrice !== matchedItem.selling_price;
      }
    }

    return {
      key: `${Date.now()}-${existingLines.length + idx}-${crypto.randomUUID().slice(0, 6)}`,
      spokenName: item.name,
      matchedItem,
      quantity,
      unit: matchedItem?.unit ?? (item.unit || 'piece'),
      unitPrice,
      priceOverridden,
      confirmed: false,
      lowConfidence: lowConfidence || !matchedItem,
    };
  });

  return [...existingLines, ...incoming];
}

export function createBulkLineFromItem(item: Item): BulkLine {
  return {
    key: `${Date.now()}-${item.id}-${crypto.randomUUID().slice(0, 6)}`,
    spokenName: item.name,
    matchedItem: item,
    quantity: 1,
    unit: item.unit,
    unitPrice: item.selling_price,
    priceOverridden: false,
    confirmed: false,
    lowConfidence: false,
  };
}

export function calculateConfirmedBulkTotal(lines: BulkLine[]): number {
  return Number(
    lines
      .filter((l) => l.confirmed)
      .reduce((sum, l) => sum + l.quantity * l.unitPrice, 0)
      .toFixed(2),
  );
}

export async function saveBulkDraftToStaging(input: {
  shopId: string;
  stagingId: string | null;
  lines: BulkLine[];
  paymentMethod: PaymentMethod;
  customerId: string | null;
  lastTranscript?: string | null;
}): Promise<string> {
  const supabase = getSupabaseClient();
  const payload: BulkStagingDraftPayload = {
    kind: 'bulk_draft',
    payment_method: input.paymentMethod,
    customer_id: input.customerId,
    lines: input.lines.map((line) => ({
      key: line.key,
      spokenName: line.spokenName,
      itemId: line.matchedItem?.id ?? null,
      quantity: line.quantity,
      unit: line.unit,
      unitPrice: line.unitPrice,
      priceOverridden: line.priceOverridden,
      confirmed: line.confirmed,
      lowConfidence: line.lowConfidence,
    })),
  };

  const flags: string[] = [];
  if (input.lines.some((l) => hasBulkLineProblems(l))) {
    flags.push('has_problem_lines');
  }
  if (input.lines.some((l) => !l.confirmed)) {
    flags.push('unconfirmed_lines');
  }

  if (input.stagingId) {
    const { error } = await supabase
      .from('staging_entries')
      .update({
        parsed_json: payload,
        transcript: input.lastTranscript ?? null,
        flags,
        status: 'pending',
      })
      .eq('id', input.stagingId)
      .eq('shop_id', input.shopId);

    if (error) throw new Error(`ड्राफ्ट सेव नहीं हुआ: ${error.message}`);
    return input.stagingId;
  }

  const { data, error } = await supabase
    .from('staging_entries')
    .insert({
      shop_id: input.shopId,
      mode: 'bulk',
      parsed_json: payload,
      transcript: input.lastTranscript ?? null,
      confidence: 0.85,
      flags,
      status: 'pending',
    })
    .select('id')
    .single();

  if (error) throw new Error(`ड्राफ्ट सेव नहीं हुआ: ${error.message}`);
  return (data as { id: string }).id;
}

export async function fetchPendingBulkDraft(
  shopId: string,
  items: Item[],
): Promise<PendingBulkDraft | null> {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase
    .from('staging_entries')
    .select('id, shop_id, mode, audio_path, recorded_at, transcript, parsed_json, confidence, flags, status, created_at')
    .eq('shop_id', shopId)
    .eq('mode', 'bulk')
    .eq('status', 'pending')
    .order('recorded_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error || !data) return null;

  const entry = data as StagingEntry;
  if (
    !entry.parsed_json ||
    !('kind' in entry.parsed_json) ||
    entry.parsed_json.kind !== 'bulk_draft'
  ) {
    return null;
  }

  const payload = entry.parsed_json;
  const lines: BulkLine[] = payload.lines.map((line) => {
    const matchedItem =
      items.find((i) => i.id === line.itemId) ??
      findMatchingItem(items, line.spokenName);
    return {
      key: line.key,
      spokenName: line.spokenName,
      matchedItem,
      quantity: line.quantity,
      unit: line.unit,
      unitPrice: line.unitPrice,
      priceOverridden: line.priceOverridden,
      confirmed: line.confirmed,
      lowConfidence: line.lowConfidence,
    };
  });

  return {
    stagingId: entry.id,
    lines,
    paymentMethod: payload.payment_method ?? 'cash',
    customerId: payload.customer_id ?? null,
    recordedAt: entry.recorded_at,
  };
}

export async function updateBulkStagingStatus(
  shopId: string,
  stagingId: string,
  status: 'confirmed' | 'rejected',
): Promise<void> {
  const supabase = getSupabaseClient();
  const { error } = await supabase
    .from('staging_entries')
    .update({ status })
    .eq('id', stagingId)
    .eq('shop_id', shopId);

  if (error) throw new Error(`ड्राफ्ट अपडेट नहीं हुआ: ${error.message}`);
}

export async function confirmBulkBill(input: {
  shopId: string;
  customerId: string | null;
  paymentMethod: PaymentMethod;
  lines: BulkLine[];
  idempotencyKey: string;
}): Promise<ConfirmBillResult> {
  const confirmedLines = input.lines.filter((line) => line.confirmed);
  if (confirmedLines.length === 0) {
    throw new Error(
      'कम से कम एक सामान को अलग से पक्का (Confirm) करना ज़रूरी है',
    );
  }

  if (input.paymentMethod === 'udhaar' && !input.customerId) {
    throw new Error('उधार बिल के लिए ग्राहक चुनना ज़रूरी है');
  }

  const billItems: BillLineInput[] = confirmedLines.map((line) => {
    if (!line.matchedItem) {
      throw new Error(`"${line.spokenName}" के लिए सही सामान चुनें`);
    }
    if (!Number.isFinite(line.quantity) || line.quantity <= 0) {
      throw new Error(`${line.matchedItem.name}: मात्रा शून्य से अधिक होनी चाहिए`);
    }
    if (!Number.isFinite(line.unitPrice) || line.unitPrice < 0) {
      throw new Error(`${line.matchedItem.name}: कीमत 0 या अधिक होनी चाहिए`);
    }
    return {
      item_id: line.matchedItem.id,
      quantity: line.quantity,
      unit_price: line.unitPrice,
      price_overridden:
        line.priceOverridden || line.unitPrice !== line.matchedItem.selling_price,
    };
  });

  const supabase = getSupabaseClient();
  const { data, error } = await supabase.rpc('confirm_bill', {
    p_shop_id: input.shopId,
    p_customer_id: input.customerId,
    p_mode: 'bulk',
    p_payment_method: input.paymentMethod,
    p_items: billItems,
    p_idempotency_key: input.idempotencyKey,
  });

  if (error) {
    throw new Error(`थोक बिल सेव नहीं हो सका: ${error.message}`);
  }

  return data as ConfirmBillResult;
}
