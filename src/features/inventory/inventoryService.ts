import { getSupabaseClient } from '../../lib/supabase';
import type {
  ConfirmPurchaseResult,
  ExtractionResult,
  Item,
} from '../../types/database';

export interface StockDraft {
  name: string;
  quantity: number;
  unit: string;
  costPrice: number;
  sellingPrice: number | null;
  matchedItem: Item | null;
}

export interface ConfirmVoicePurchaseInput {
  shopId: string;
  matchedItem: Item | null;
  name: string;
  unit: string;
  quantity: number;
  costPrice: number;
  sellingPrice: number | null;
  updateCostPrice: boolean;
  idempotencyKey: string;
}

export interface StockQueryAnswer {
  headline: string;
  spokenText: string;
  matchedItems: Item[];
  lowStockItems: Item[];
}

export async function fetchShopItems(shopId: string): Promise<Item[]> {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase
    .from('items')
    .select(
      'id, shop_id, name, aliases, unit, cost_price, selling_price, stock, low_stock_threshold, created_at',
    )
    .eq('shop_id', shopId)
    .order('name', { ascending: true });

  if (error) throw error;
  return (data ?? []).map((row) => ({
    ...(row as Item),
    cost_price: Number(row.cost_price),
    selling_price: Number(row.selling_price),
    stock: Number(row.stock),
    low_stock_threshold: Number(row.low_stock_threshold),
  }));
}

export function getLowStockItems(items: Item[]): Item[] {
  return items.filter((item) => item.stock <= item.low_stock_threshold);
}

export function findMatchingItem(items: Item[], spokenName: string): Item | null {
  const query = spokenName.trim().toLowerCase();
  if (!query) return null;

  // 1. Exact name or alias match
  const exact = items.find(
    (item) =>
      item.name.trim().toLowerCase() === query ||
      item.aliases.some((alias) => alias.trim().toLowerCase() === query),
  );
  if (exact) return exact;

  // 2. Partial match on name or alias
  const partial = items.find(
    (item) =>
      item.name.trim().toLowerCase().includes(query) ||
      query.includes(item.name.trim().toLowerCase()) ||
      item.aliases.some((alias) => {
        const cleanAlias = alias.trim().toLowerCase();
        return cleanAlias.includes(query) || query.includes(cleanAlias);
      }),
  );

  return partial ?? null;
}

export function createStockDraftFromExtraction(
  extraction: ExtractionResult,
  items: Item[],
): StockDraft | null {
  const first = extraction.items[0];
  if (!first) return null;

  const matchedItem = findMatchingItem(items, first.name);
  const costPrice =
    first.cost_price ??
    matchedItem?.cost_price ??
    (extraction.amount !== null && first.quantity > 0
      ? Number((extraction.amount / first.quantity).toFixed(2))
      : 0);

  const sellingPrice =
    first.selling_price ?? matchedItem?.selling_price ?? null;

  return {
    name: matchedItem?.name ?? first.name,
    quantity: first.quantity > 0 ? first.quantity : 1,
    unit: first.unit || matchedItem?.unit || 'piece',
    costPrice,
    sellingPrice,
    matchedItem,
  };
}

export function buildStockReadbackText(draft: StockDraft): string {
  const parts = [
    `${draft.name}, ${draft.quantity} ${draft.unit}`,
    `खरीद ${draft.costPrice} रुपये`,
  ];

  if (draft.sellingPrice !== null) {
    parts.push(`बिक्री ${draft.sellingPrice} रुपये`);
  }

  if (!draft.matchedItem) {
    parts.push('यह नया सामान जोड़ा जाएगा');
  } else if (draft.costPrice !== draft.matchedItem.cost_price) {
    parts.push(
      `खरीद भाव ${draft.matchedItem.cost_price} से बदलकर ${draft.costPrice} रुपये है`,
    );
  }

  parts.push('ठीक है?');
  return parts.join(', ');
}

export function buildStockQueryAnswer(
  extraction: ExtractionResult,
  items: Item[],
): StockQueryAnswer {
  if (extraction.query_type === 'low_stock') {
    const lowStock = getLowStockItems(items);
    if (lowStock.length === 0) {
      return {
        headline: 'सभी सामान पर्याप्त स्टॉक में हैं',
        spokenText: 'अभी कोई भी सामान खत्म होने वाला नहीं है। सब स्टॉक पर्याप्त है।',
        matchedItems: [],
        lowStockItems: [],
      };
    }

    const summaryList = lowStock
      .slice(0, 5)
      .map((item) => `${item.name} ${item.stock} ${item.unit}`)
      .join(', ');

    return {
      headline: `${lowStock.length} सामान कम स्टॉक में हैं`,
      spokenText: `कम स्टॉक वाले सामान हैं: ${summaryList}.`,
      matchedItems: lowStock,
      lowStockItems: lowStock,
    };
  }

  const targetName = extraction.items[0]?.name ?? '';
  const matched = targetName ? findMatchingItem(items, targetName) : null;

  if (!matched) {
    return {
      headline: targetName
        ? `"${targetName}" स्टॉक में नहीं मिला`
        : 'कौन से सामान का स्टॉक देखना है?',
      spokenText: targetName
        ? `${targetName} आपकी सूची में नहीं मिला।`
        : 'कृपया सामान का नाम फिर से बोलें।',
      matchedItems: [],
      lowStockItems: getLowStockItems(items),
    };
  }

  const isLow = matched.stock <= matched.low_stock_threshold;
  const alertSuffix = isLow ? ' स्टॉक कम है, नया माल मंगवाएं।' : '';

  return {
    headline: `${matched.name}: ${matched.stock} ${matched.unit} बचा है`,
    spokenText: `${matched.name} ${matched.stock} ${matched.unit} बचा है।${alertSuffix}`,
    matchedItems: [matched],
    lowStockItems: isLow ? [matched] : [],
  };
}

export async function confirmVoicePurchase(
  input: ConfirmVoicePurchaseInput,
): Promise<{ result: ConfirmPurchaseResult; item: Item; createdNewItem: boolean }> {
  const supabase = getSupabaseClient();
  const cleanName = input.name.trim();
  const cleanUnit = input.unit.trim() || 'piece';

  if (!cleanName) {
    throw new Error('सामान का नाम ज़रूरी है (Item name is required)');
  }
  if (!Number.isFinite(input.quantity) || input.quantity <= 0) {
    throw new Error('मात्रा शून्य से अधिक होनी चाहिए (Quantity must be > 0)');
  }
  if (!Number.isFinite(input.costPrice) || input.costPrice < 0) {
    throw new Error('खरीद भाव 0 या अधिक होना चाहिए (Cost price must be >= 0)');
  }

  let targetItem = input.matchedItem;
  let createdNewItem = false;

  if (!targetItem) {
    const sellingPrice =
      input.sellingPrice !== null && Number.isFinite(input.sellingPrice)
        ? input.sellingPrice
        : input.costPrice;

    if (sellingPrice < 0) {
      throw new Error('बिक्री भाव 0 या अधिक होना चाहिए (Selling price must be >= 0)');
    }

    const { data: insertedItem, error: insertError } = await supabase
      .from('items')
      .insert({
        shop_id: input.shopId,
        name: cleanName,
        aliases: [],
        unit: cleanUnit,
        cost_price: input.costPrice,
        selling_price: sellingPrice,
        stock: 0,
        low_stock_threshold: 5,
      })
      .select(
        'id, shop_id, name, aliases, unit, cost_price, selling_price, stock, low_stock_threshold, created_at',
      )
      .single();

    if (insertError) {
      throw new Error(`नया सामान नहीं बन सका: ${insertError.message}`);
    }

    targetItem = {
      ...(insertedItem as Item),
      cost_price: Number(insertedItem.cost_price),
      selling_price: Number(insertedItem.selling_price),
      stock: Number(insertedItem.stock),
      low_stock_threshold: Number(insertedItem.low_stock_threshold),
    };
    createdNewItem = true;
  }

  const { data: rpcData, error: rpcError } = await supabase.rpc(
    'confirm_purchase',
    {
      p_shop_id: input.shopId,
      p_item_id: targetItem.id,
      p_quantity: input.quantity,
      p_cost_price: input.costPrice,
      p_idempotency_key: input.idempotencyKey,
      p_update_cost_price: createdNewItem ? true : input.updateCostPrice,
      p_selling_price:
        input.sellingPrice !== null && Number.isFinite(input.sellingPrice)
          ? input.sellingPrice
          : null,
    },
  );

  if (rpcError) {
    throw new Error(`स्टॉक सेव नहीं हो सका: ${rpcError.message}`);
  }

  const result = rpcData as ConfirmPurchaseResult;
  const updatedItem: Item = {
    ...targetItem,
    stock: Number(result.new_stock),
    cost_price: Number(result.new_cost_price),
    selling_price:
      input.sellingPrice !== null && Number.isFinite(input.sellingPrice)
        ? input.sellingPrice
        : targetItem.selling_price,
  };

  return {
    result,
    item: updatedItem,
    createdNewItem,
  };
}
