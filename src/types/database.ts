export type BillMode = 'normal' | 'bulk' | 'rush';
export type PaymentMethod = 'cash' | 'upi' | 'udhaar';
export type LedgerEntryType = 'udhaar_given' | 'udhaar_received' | 'expense';
export type StagingMode = 'bulk' | 'rush';
export type StagingStatus = 'pending' | 'confirmed' | 'rejected';

export interface Shop {
  id: string;
  owner_id: string;
  name: string;
  language: string;
  upi_id: string | null;
  created_at: string;
}

export interface Item {
  id: string;
  shop_id: string;
  name: string;
  aliases: string[];
  unit: string;
  cost_price: number;
  selling_price: number;
  stock: number;
  low_stock_threshold: number;
  created_at: string;
}

export interface Purchase {
  id: string;
  shop_id: string;
  item_id: string;
  quantity: number;
  cost_price: number;
  idempotency_key: string;
  created_at: string;
}

export interface Customer {
  id: string;
  shop_id: string;
  name: string;
  phone: string | null;
  balance: number;
  created_at: string;
}

export interface Bill {
  id: string;
  shop_id: string;
  customer_id: string | null;
  mode: BillMode;
  payment_method: PaymentMethod;
  total: number;
  idempotency_key: string;
  created_at: string;
}

export interface SaleItem {
  id: string;
  bill_id: string;
  item_id: string;
  quantity: number;
  unit_price: number;
  cost_price_at_sale: number;
  price_overridden: boolean;
}

export interface LedgerEntry {
  id: string;
  shop_id: string;
  customer_id: string | null;
  type: LedgerEntryType;
  amount: number;
  category: string | null;
  bill_id: string | null;
  idempotency_key: string;
  created_at: string;
}

export interface BulkStagingLinePayload {
  key: string;
  spokenName: string;
  itemId: string | null;
  quantity: number;
  unit: string;
  unitPrice: number;
  priceOverridden: boolean;
  confirmed: boolean;
  lowConfidence: boolean;
}

export interface BulkStagingDraftPayload {
  kind: 'bulk_draft';
  lines: BulkStagingLinePayload[];
  payment_method: PaymentMethod;
  customer_id: string | null;
}

export interface StagingEntry {
  id: string;
  shop_id: string;
  mode: StagingMode;
  audio_path: string | null;
  recorded_at: string;
  transcript: string | null;
  parsed_json: ExtractionResult | BulkStagingDraftPayload | null;
  confidence: number | null;
  flags: string[];
  status: StagingStatus;
  created_at: string;
}

export type ExtractionIntent =
  | 'add_stock'
  | 'sale'
  | 'udhaar_received'
  | 'expense'
  | 'query';

export type QueryType =
  | 'today_sales'
  | 'profit'
  | 'customer_balance'
  | 'stock_left'
  | 'expenses'
  | 'low_stock';

export interface ExtractionItem {
  name: string;
  quantity: number;
  unit: string;
  price_override: number | null;
  cost_price: number | null;
  selling_price: number | null;
}

export interface ExtractionResult {
  intent: ExtractionIntent;
  customer_name: string | null;
  items: ExtractionItem[];
  amount: number | null;
  payment_method: PaymentMethod | null;
  query_type: QueryType | null;
  confidence: number;
  needs_clarification: string | null;
}

export interface BillLineInput {
  item_id: string;
  quantity: number;
  unit_price?: number | null;
  price_overridden?: boolean;
}

export interface BillWarning {
  type: 'negative_stock' | 'low_stock' | 'price_below_cost';
  item_id: string;
  item_name: string;
  stock?: number;
  unit_price?: number;
  cost_price?: number;
}

export interface ConfirmBillResult {
  bill_id: string;
  total: number;
  payment_method: PaymentMethod;
  warnings: BillWarning[];
}

export interface ConfirmPurchaseResult {
  purchase_id: string;
  item_id: string;
  new_stock: number;
  previous_cost_price: number;
  new_cost_price: number;
  cost_price_changed: boolean;
  cost_price_updated: boolean;
}

export interface RecordUdhaarReceivedResult {
  ledger_entry_id: string;
  customer_id: string;
  previous_balance: number;
  new_balance: number;
}

export interface RecordExpenseResult {
  ledger_entry_id: string;
  amount: number;
  category: string;
}
