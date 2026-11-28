-- Phase 1: Initial Database Schema
-- Strict shop-level isolation across all business tables.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Shops
CREATE TABLE IF NOT EXISTS public.shops (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(trim(name)) > 0),
  language text NOT NULL DEFAULT 'hi',
  upi_id text NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS shops_owner_id_idx ON public.shops (owner_id);

-- 2. Items (Inventory)
CREATE TABLE IF NOT EXISTS public.items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id uuid NOT NULL REFERENCES public.shops(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(trim(name)) > 0),
  aliases text[] NOT NULL DEFAULT '{}',
  unit text NOT NULL DEFAULT 'piece',
  cost_price numeric(12, 2) NOT NULL CHECK (cost_price >= 0),
  selling_price numeric(12, 2) NOT NULL CHECK (selling_price >= 0),
  -- Stock may go below zero during fast sales; negative stock triggers a warning
  stock numeric(12, 3) NOT NULL DEFAULT 0,
  low_stock_threshold numeric(12, 3) NOT NULL DEFAULT 5 CHECK (low_stock_threshold >= 0),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS items_shop_id_idx ON public.items (shop_id);
CREATE UNIQUE INDEX IF NOT EXISTS items_shop_lower_name_idx ON public.items (shop_id, lower(name));

-- 3. Purchases (Confirmed stock additions)
CREATE TABLE IF NOT EXISTS public.purchases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id uuid NOT NULL REFERENCES public.shops(id) ON DELETE CASCADE,
  item_id uuid NOT NULL REFERENCES public.items(id) ON DELETE RESTRICT,
  quantity numeric(12, 3) NOT NULL CHECK (quantity > 0),
  cost_price numeric(12, 2) NOT NULL CHECK (cost_price >= 0),
  idempotency_key uuid NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS purchases_shop_created_idx ON public.purchases (shop_id, created_at DESC);

-- 4. Customers
CREATE TABLE IF NOT EXISTS public.customers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id uuid NOT NULL REFERENCES public.shops(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(trim(name)) > 0),
  phone text NULL,
  balance numeric(12, 2) NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS customers_shop_id_idx ON public.customers (shop_id);
CREATE INDEX IF NOT EXISTS customers_shop_name_idx ON public.customers (shop_id, lower(name));

-- 5. Bills (Confirmed sales)
CREATE TABLE IF NOT EXISTS public.bills (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id uuid NOT NULL REFERENCES public.shops(id) ON DELETE CASCADE,
  customer_id uuid NULL REFERENCES public.customers(id) ON DELETE SET NULL,
  mode text NOT NULL CHECK (mode IN ('normal', 'bulk', 'rush')),
  payment_method text NOT NULL CHECK (payment_method IN ('cash', 'upi', 'udhaar')),
  total numeric(12, 2) NOT NULL CHECK (total >= 0),
  idempotency_key uuid NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS bills_shop_created_idx ON public.bills (shop_id, created_at DESC);
CREATE INDEX IF NOT EXISTS bills_customer_id_idx ON public.bills (customer_id);

-- 6. Sale Items (Line items for confirmed bills)
CREATE TABLE IF NOT EXISTS public.sale_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bill_id uuid NOT NULL REFERENCES public.bills(id) ON DELETE CASCADE,
  item_id uuid NOT NULL REFERENCES public.items(id) ON DELETE RESTRICT,
  quantity numeric(12, 3) NOT NULL CHECK (quantity > 0),
  unit_price numeric(12, 2) NOT NULL CHECK (unit_price >= 0),
  cost_price_at_sale numeric(12, 2) NOT NULL CHECK (cost_price_at_sale >= 0),
  price_overridden boolean NOT NULL DEFAULT false
);

CREATE INDEX IF NOT EXISTS sale_items_bill_id_idx ON public.sale_items (bill_id);
CREATE INDEX IF NOT EXISTS sale_items_item_id_idx ON public.sale_items (item_id);

-- 7. Ledger Entries (Confirmed udhaar & expenses)
CREATE TABLE IF NOT EXISTS public.ledger_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id uuid NOT NULL REFERENCES public.shops(id) ON DELETE CASCADE,
  customer_id uuid NULL REFERENCES public.customers(id) ON DELETE SET NULL,
  type text NOT NULL CHECK (type IN ('udhaar_given', 'udhaar_received', 'expense')),
  amount numeric(12, 2) NOT NULL CHECK (amount > 0),
  category text NULL,
  bill_id uuid NULL REFERENCES public.bills(id) ON DELETE SET NULL,
  idempotency_key uuid NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ledger_entries_shop_created_idx ON public.ledger_entries (shop_id, created_at DESC);
CREATE INDEX IF NOT EXISTS ledger_entries_customer_id_idx ON public.ledger_entries (customer_id);

-- 8. Staging Entries (Temporary unconfirmed bulk/rush drafts - never affects stock/ledgers)
CREATE TABLE IF NOT EXISTS public.staging_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id uuid NOT NULL REFERENCES public.shops(id) ON DELETE CASCADE,
  mode text NOT NULL CHECK (mode IN ('bulk', 'rush')),
  audio_path text NULL,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  transcript text NULL,
  parsed_json jsonb NULL,
  confidence numeric(4, 3) NULL CHECK (confidence IS NULL OR (confidence >= 0 AND confidence <= 1)),
  flags text[] NOT NULL DEFAULT '{}',
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'rejected')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS staging_entries_shop_status_idx ON public.staging_entries (shop_id, status, recorded_at DESC);

-- 9. RPC Idempotency Store (guarantees repeated RPC calls return exact original result)
CREATE TABLE IF NOT EXISTS public.rpc_idempotency (
  idempotency_key uuid PRIMARY KEY,
  shop_id uuid NOT NULL REFERENCES public.shops(id) ON DELETE CASCADE,
  rpc_name text NOT NULL,
  result jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS rpc_idempotency_shop_idx ON public.rpc_idempotency (shop_id);
