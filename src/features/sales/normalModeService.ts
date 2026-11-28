import { getSupabaseClient } from '../../lib/supabase';
import type {
  BillLineInput,
  BillMode,
  ConfirmBillResult,
  Customer,
  ExtractionResult,
  Item,
  PaymentMethod,
  RecordExpenseResult,
} from '../../types/database';
import { findMatchingCustomers } from '../customers/customerService';
import { findMatchingItem } from '../inventory/inventoryService';

export type VoiceReplyKind = 'confirm' | 'cancel' | 'correction';

export interface SaleDraftLine {
  key: string;
  spokenName: string;
  matchedItem: Item | null;
  quantity: number;
  unit: string;
  unitPrice: number;
  priceOverridden: boolean;
}

export interface SaleDraft {
  lines: SaleDraftLine[];
  paymentMethod: PaymentMethod;
  spokenCustomerName: string | null;
  selectedCustomerId: string | null;
  ambiguousCustomers: Customer[];
  needsClarification: string | null;
  sourceExtraction: ExtractionResult;
}

export interface LineSafetyFlags {
  unmatchedItem: boolean;
  belowCost: boolean;
  negativeStock: boolean;
  unusualAmount: boolean;
}

const CONFIRM_PHRASES = [
  'haan',
  'han',
  'ha',
  'हां',
  'हाँ',
  'जी',
  'ji',
  'theek hai',
  'thik hai',
  'ठीक है',
  'सही है',
  'sahi hai',
  'ok',
  'okay',
  'confirm',
  'pakka',
  'पक्का',
  'kar do',
  'कर दो',
];

const CANCEL_PHRASES = [
  'cancel',
  'radd',
  'रद्द',
  'mat karo',
  'मत करो',
  'chhodo',
  'छोड़ो',
];

export function classifyVoiceReply(transcript: string): VoiceReplyKind {
  const normalized = transcript
    .trim()
    .toLowerCase()
    .replace(/[।.,!?]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!normalized) return 'correction';

  if (
    CANCEL_PHRASES.some(
      (phrase) => normalized === phrase || normalized.startsWith(`${phrase} `),
    )
  ) {
    return 'cancel';
  }

  // Only treat short utterances without negation ("nahi") as confirmation
  const hasNegation =
    normalized.includes('nahi') ||
    normalized.includes('naa') ||
    normalized.includes('नहीं');
  if (!hasNegation) {
    let remaining = normalized;
    let matched = true;
    while (remaining.length > 0 && matched) {
      matched = false;
      for (const phrase of CONFIRM_PHRASES) {
        if (remaining === phrase) {
          remaining = '';
          matched = true;
          break;
        }
        if (remaining.startsWith(`${phrase} `)) {
          remaining = remaining.slice(phrase.length).trim();
          matched = true;
          break;
        }
      }
    }
    if (remaining.length === 0) {
      return 'confirm';
    }
  }

  return 'correction';
}

export function evaluateLineSafetyFlags(line: SaleDraftLine): LineSafetyFlags {
  if (!line.matchedItem) {
    return {
      unmatchedItem: true,
      belowCost: false,
      negativeStock: false,
      unusualAmount: false,
    };
  }

  const { cost_price, selling_price, stock } = line.matchedItem;
  const lineTotal = line.quantity * line.unitPrice;
  const belowCost = line.unitPrice < cost_price;
  const negativeStock = stock - line.quantity < 0;

  const unusualPrice =
    selling_price > 0 &&
    (line.unitPrice > selling_price * 2.5 || line.unitPrice < selling_price * 0.4);
  const unusualTotal = line.quantity >= 50 || lineTotal >= 10000;

  return {
    unmatchedItem: false,
    belowCost,
    negativeStock,
    unusualAmount: unusualPrice || unusualTotal,
  };
}

export function createSaleDraftFromExtraction(
  extraction: ExtractionResult,
  items: Item[],
  customers: Customer[],
): SaleDraft {
  const lines: SaleDraftLine[] = extraction.items.map((item, idx) => {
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
      const expectedTotal = Number((quantity * matchedItem.selling_price).toFixed(2));
      if (Math.abs(extraction.amount - expectedTotal) >= 0.5) {
        unitPrice = Number((extraction.amount / quantity).toFixed(2));
        priceOverridden = unitPrice !== matchedItem.selling_price;
      }
    }

    return {
      key: `${matchedItem?.id ?? item.name}-${idx}`,
      spokenName: item.name,
      matchedItem,
      quantity,
      unit: matchedItem?.unit ?? (item.unit || 'piece'),
      unitPrice,
      priceOverridden,
    };
  });

  const matches = findMatchingCustomers(customers, extraction.customer_name);
  const selectedCustomerId = matches.length === 1 ? matches[0].id : null;
  const ambiguousCustomers = matches.length > 1 ? matches : [];

  return {
    lines,
    paymentMethod: extraction.payment_method ?? 'cash',
    spokenCustomerName: extraction.customer_name,
    selectedCustomerId,
    ambiguousCustomers,
    needsClarification: extraction.needs_clarification,
    sourceExtraction: extraction,
  };
}

export function createQuickTapSaleDraft(item: Item): SaleDraft {
  return {
    lines: [
      {
        key: `${item.id}-0`,
        spokenName: item.name,
        matchedItem: item,
        quantity: 1,
        unit: item.unit,
        unitPrice: item.selling_price,
        priceOverridden: false,
      },
    ],
    paymentMethod: 'cash',
    spokenCustomerName: null,
    selectedCustomerId: null,
    ambiguousCustomers: [],
    needsClarification: null,
    sourceExtraction: {
      intent: 'sale',
      customer_name: null,
      items: [
        {
          name: item.name,
          quantity: 1,
          unit: item.unit,
          price_override: null,
          cost_price: item.cost_price,
          selling_price: item.selling_price,
        },
      ],
      amount: item.selling_price,
      payment_method: 'cash',
      query_type: null,
      confidence: 1,
      needs_clarification: null,
    },
  };
}

export function calculateDraftTotal(lines: SaleDraftLine[]): number {
  return Number(
    lines
      .reduce((sum, line) => sum + line.quantity * line.unitPrice, 0)
      .toFixed(2),
  );
}

export function buildSaleReadbackText(
  draft: SaleDraft,
  customers: Customer[],
): string {
  if (draft.ambiguousCustomers.length > 1) {
    const names = draft.ambiguousCustomers.map((c) => c.name).join(' या ');
    return `कौन सा ग्राहक चुनें: ${names}?`;
  }

  const selectedCustomer = customers.find(
    (c) => c.id === draft.selectedCustomerId,
  );
  const customerPart = selectedCustomer?.name ?? draft.spokenCustomerName;

  const itemsText = draft.lines
    .map((line) => `${line.quantity} ${line.unit} ${line.matchedItem?.name ?? line.spokenName}`)
    .join(', ');

  const total = calculateDraftTotal(draft.lines);
  const paymentWord =
    draft.paymentMethod === 'udhaar'
      ? 'उधार'
      : draft.paymentMethod === 'upi'
        ? 'UPI'
        : 'नकद';

  const belowCostLine = draft.lines.find((line) => {
    const flags = evaluateLineSafetyFlags(line);
    return flags.belowCost;
  });

  const parts: string[] = [];
  if (customerPart) parts.push(customerPart);
  if (itemsText) parts.push(itemsText);
  parts.push(`${total} रुपये ${paymentWord}`);

  if (belowCostLine?.matchedItem) {
    parts.push(
      `खरीद भाव ${belowCostLine.matchedItem.cost_price} से कम है, ठीक है?`,
    );
  } else {
    parts.push('ठीक है?');
  }

  return parts.join(', ');
}

export async function confirmNormalBill(input: {
  shopId: string;
  customerId: string | null;
  paymentMethod: PaymentMethod;
  lines: SaleDraftLine[];
  idempotencyKey: string;
  mode?: BillMode;
}): Promise<ConfirmBillResult> {
  if (input.lines.length === 0) {
    throw new Error('बिल में कम से कम एक सामान होना चाहिए');
  }

  if (input.paymentMethod === 'udhaar' && !input.customerId) {
    throw new Error('उधार बिल के लिए ग्राहक चुनना ज़रूरी है');
  }

  const billItems: BillLineInput[] = input.lines.map((line) => {
    if (!line.matchedItem) {
      throw new Error(`"${line.spokenName}" सूची में नहीं मिला — कृपया सही सामान चुनें`);
    }
    if (!Number.isFinite(line.quantity) || line.quantity <= 0) {
      throw new Error('मात्रा शून्य से अधिक होनी चाहिए');
    }
    if (!Number.isFinite(line.unitPrice) || line.unitPrice < 0) {
      throw new Error('कीमत 0 या अधिक होनी चाहिए');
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
    p_mode: input.mode ?? 'normal',
    p_payment_method: input.paymentMethod,
    p_items: billItems,
    p_idempotency_key: input.idempotencyKey,
  });

  if (error) {
    throw new Error(`बिल सेव नहीं हो सका: ${error.message}`);
  }

  return data as ConfirmBillResult;
}

export async function confirmNormalExpense(input: {
  shopId: string;
  amount: number;
  category: string;
  idempotencyKey: string;
}): Promise<RecordExpenseResult> {
  if (!Number.isFinite(input.amount) || input.amount <= 0) {
    throw new Error('खर्च की रकम शून्य से अधिक होनी चाहिए');
  }

  const supabase = getSupabaseClient();
  const { data, error } = await supabase.rpc('record_expense', {
    p_shop_id: input.shopId,
    p_amount: input.amount,
    p_category: input.category.trim() || 'general',
    p_idempotency_key: input.idempotencyKey,
  });

  if (error) {
    throw new Error(`खर्च सेव नहीं हो सका: ${error.message}`);
  }

  return data as RecordExpenseResult;
}
