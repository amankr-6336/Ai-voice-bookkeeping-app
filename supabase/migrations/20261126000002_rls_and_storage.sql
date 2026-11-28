-- Phase 1: Row Level Security (RLS) & Private Audio Storage Bucket

-- Helper function to check shop ownership cleanly in policies and RPCs
CREATE OR REPLACE FUNCTION public.is_shop_owner(target_shop_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.shops s
    WHERE s.id = target_shop_id
      AND s.owner_id = auth.uid()
  );
$$;

REVOKE ALL ON FUNCTION public.is_shop_owner(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_shop_owner(uuid) TO authenticated, service_role;

-- Enable RLS on ALL business tables
ALTER TABLE public.shops ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.purchases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bills ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sale_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ledger_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.staging_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rpc_idempotency ENABLE ROW LEVEL SECURITY;

-- Shops policies: only the owner can view or manage their shop
CREATE POLICY shops_select_own ON public.shops
  FOR SELECT TO authenticated
  USING (owner_id = auth.uid());

CREATE POLICY shops_insert_own ON public.shops
  FOR INSERT TO authenticated
  WITH CHECK (owner_id = auth.uid());

CREATE POLICY shops_update_own ON public.shops
  FOR UPDATE TO authenticated
  USING (owner_id = auth.uid())
  WITH CHECK (owner_id = auth.uid());

CREATE POLICY shops_delete_own ON public.shops
  FOR DELETE TO authenticated
  USING (owner_id = auth.uid());

-- Items policies: strict shop_id isolation
CREATE POLICY items_select_own ON public.items
  FOR SELECT TO authenticated
  USING (public.is_shop_owner(shop_id));

CREATE POLICY items_insert_own ON public.items
  FOR INSERT TO authenticated
  WITH CHECK (public.is_shop_owner(shop_id));

CREATE POLICY items_update_own ON public.items
  FOR UPDATE TO authenticated
  USING (public.is_shop_owner(shop_id))
  WITH CHECK (public.is_shop_owner(shop_id));

CREATE POLICY items_delete_own ON public.items
  FOR DELETE TO authenticated
  USING (public.is_shop_owner(shop_id));

-- Customers policies: strict shop_id isolation
CREATE POLICY customers_select_own ON public.customers
  FOR SELECT TO authenticated
  USING (public.is_shop_owner(shop_id));

CREATE POLICY customers_insert_own ON public.customers
  FOR INSERT TO authenticated
  WITH CHECK (public.is_shop_owner(shop_id));

CREATE POLICY customers_update_own ON public.customers
  FOR UPDATE TO authenticated
  USING (public.is_shop_owner(shop_id))
  WITH CHECK (public.is_shop_owner(shop_id));

CREATE POLICY customers_delete_own ON public.customers
  FOR DELETE TO authenticated
  USING (public.is_shop_owner(shop_id));

-- Staging entries policies: temporary drafts scoped by shop_id
CREATE POLICY staging_entries_select_own ON public.staging_entries
  FOR SELECT TO authenticated
  USING (public.is_shop_owner(shop_id));

CREATE POLICY staging_entries_insert_own ON public.staging_entries
  FOR INSERT TO authenticated
  WITH CHECK (public.is_shop_owner(shop_id));

CREATE POLICY staging_entries_update_own ON public.staging_entries
  FOR UPDATE TO authenticated
  USING (public.is_shop_owner(shop_id))
  WITH CHECK (public.is_shop_owner(shop_id));

CREATE POLICY staging_entries_delete_own ON public.staging_entries
  FOR DELETE TO authenticated
  USING (public.is_shop_owner(shop_id));

-- Financial tables: READ-ONLY for authenticated clients via RLS.
-- All inserts/updates happen exclusively inside SECURITY DEFINER PostgreSQL RPCs.
CREATE POLICY purchases_select_own ON public.purchases
  FOR SELECT TO authenticated
  USING (public.is_shop_owner(shop_id));

CREATE POLICY bills_select_own ON public.bills
  FOR SELECT TO authenticated
  USING (public.is_shop_owner(shop_id));

CREATE POLICY sale_items_select_own ON public.sale_items
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.bills b
      WHERE b.id = sale_items.bill_id
        AND public.is_shop_owner(b.shop_id)
    )
  );

CREATE POLICY ledger_entries_select_own ON public.ledger_entries
  FOR SELECT TO authenticated
  USING (public.is_shop_owner(shop_id));

CREATE POLICY rpc_idempotency_select_own ON public.rpc_idempotency
  FOR SELECT TO authenticated
  USING (public.is_shop_owner(shop_id));

-- Private Storage Bucket for voice recordings
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'voice-audio',
  'voice-audio',
  false,
  10485760,
  ARRAY[
    'audio/webm',
    'audio/ogg',
    'audio/mp4',
    'audio/mpeg',
    'audio/mp3',
    'audio/wav',
    'audio/x-m4a'
  ]
)
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- Storage RLS: object paths must be `<shop_id>/<filename>` and owned by auth.uid()
CREATE POLICY voice_audio_select_own ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'voice-audio'
    AND (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    AND public.is_shop_owner(((storage.foldername(name))[1])::uuid)
  );

CREATE POLICY voice_audio_insert_own ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'voice-audio'
    AND (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    AND public.is_shop_owner(((storage.foldername(name))[1])::uuid)
  );

CREATE POLICY voice_audio_update_own ON storage.objects
  FOR UPDATE TO authenticated
  USING (
    bucket_id = 'voice-audio'
    AND (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    AND public.is_shop_owner(((storage.foldername(name))[1])::uuid)
  )
  WITH CHECK (
    bucket_id = 'voice-audio'
    AND (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    AND public.is_shop_owner(((storage.foldername(name))[1])::uuid)
  );

CREATE POLICY voice_audio_delete_own ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'voice-audio'
    AND (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    AND public.is_shop_owner(((storage.foldername(name))[1])::uuid)
  );
