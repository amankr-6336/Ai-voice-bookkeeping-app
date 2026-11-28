-- Phase 11 Fix: Explicit PostgreSQL table-level GRANTs for hosted Supabase projects
-- Both table privileges (GRANT) and Row Level Security (RLS) policies are required.

GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;

-- Read/write tables (strictly filtered by RLS policies)
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.shops TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.items TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.customers TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.staging_entries TO authenticated;

-- Financial tables: READ-ONLY for authenticated clients (mutations via SECURITY DEFINER RPCs only)
GRANT SELECT ON TABLE public.purchases TO authenticated;
GRANT SELECT ON TABLE public.bills TO authenticated;
GRANT SELECT ON TABLE public.sale_items TO authenticated;
GRANT SELECT ON TABLE public.ledger_entries TO authenticated;
GRANT SELECT ON TABLE public.rpc_idempotency TO authenticated;

-- Ensure anon has zero direct access to business tables
REVOKE ALL ON TABLE
  public.shops,
  public.items,
  public.purchases,
  public.customers,
  public.bills,
  public.sale_items,
  public.ledger_entries,
  public.staging_entries,
  public.rpc_idempotency
FROM anon;

GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated;

NOTIFY pgrst, 'reload schema';
