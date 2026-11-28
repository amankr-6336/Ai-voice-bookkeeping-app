import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const rootDir = resolve(process.cwd());
const readMigration = (name: string) =>
  readFileSync(resolve(rootDir, 'supabase/migrations', name), 'utf8');

describe('Phase 1 SQL Schema, RLS, Storage, and Financial RPCs', () => {
  const schemaSql = readMigration('20261126000001_initial_schema.sql');
  const rlsSql = readMigration('20261126000002_rls_and_storage.sql');
  const rpcSql = readMigration('20261126000003_rpc_functions.sql');
  const seedSql = readFileSync(resolve(rootDir, 'supabase/seed.sql'), 'utf8');

  it('defines all required business tables and idempotency store', () => {
    const tables = [
      'shops',
      'items',
      'purchases',
      'customers',
      'bills',
      'sale_items',
      'ledger_entries',
      'staging_entries',
      'rpc_idempotency',
    ];

    for (const table of tables) {
      expect(schemaSql).toMatch(new RegExp(`CREATE TABLE IF NOT EXISTS public\\.${table}\\b`));
    }

    expect(schemaSql).toContain("mode IN ('normal', 'bulk', 'rush')");
    expect(schemaSql).toContain("payment_method IN ('cash', 'upi', 'udhaar')");
    expect(schemaSql).toContain("type IN ('udhaar_given', 'udhaar_received', 'expense')");
    expect(schemaSql).toContain("status IN ('pending', 'confirmed', 'rejected')");
    expect(schemaSql).toContain('cost_price_at_sale');
    expect(schemaSql).toContain('price_overridden');
  });

  it('enables RLS on every business table and restricts financial table writes to RPCs', () => {
    const tables = [
      'shops',
      'items',
      'purchases',
      'customers',
      'bills',
      'sale_items',
      'ledger_entries',
      'staging_entries',
      'rpc_idempotency',
    ];

    for (const table of tables) {
      expect(rlsSql).toContain(`ALTER TABLE public.${table} ENABLE ROW LEVEL SECURITY;`);
    }

    // Financial tables must NOT have direct INSERT/UPDATE/DELETE policies
    for (const finTable of ['purchases', 'bills', 'sale_items', 'ledger_entries']) {
      expect(rlsSql).toMatch(new RegExp(`ON public\\.${finTable}\\s+FOR SELECT`, 'i'));
      expect(rlsSql).not.toMatch(
        new RegExp(`ON public\\.${finTable}\\s+FOR (INSERT|UPDATE|DELETE)`, 'i'),
      );
    }

    const grantsSql = readMigration('20261126000005_table_grants.sql');
    expect(grantsSql).toContain('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.shops TO authenticated;');
    expect(grantsSql).toContain('GRANT SELECT ON TABLE public.bills TO authenticated;');
    expect(grantsSql).not.toMatch(/GRANT (INSERT|UPDATE|DELETE).*ON TABLE public\.(bills|purchases|sale_items|ledger_entries)/i);
  });

  it('creates private voice-audio storage bucket with shop-scoped RLS policies', () => {
    expect(rlsSql).toContain("'voice-audio'");
    expect(rlsSql).toMatch(/VALUES\s*\(\s*'voice-audio',\s*'voice-audio',\s*false/s);
    expect(rlsSql).toContain('ON storage.objects');
    expect(rlsSql).toContain('public.is_shop_owner(((storage.foldername(name))[1])::uuid)');
  });

  it('defines atomic, idempotent, SECURITY DEFINER financial RPCs', () => {
    const udhaarGivenSql = readMigration('20261126000004_udhaar_given_rpc.sql');
    const rpcs = [
      'confirm_bill',
      'confirm_purchase',
      'record_udhaar_received',
      'record_expense',
    ];

    for (const rpc of rpcs) {
      expect(rpcSql).toContain(`CREATE OR REPLACE FUNCTION public.${rpc}`);
      expect(rpcSql).toContain(`REVOKE ALL ON FUNCTION public.${rpc}`);
      expect(rpcSql).toContain(`GRANT EXECUTE ON FUNCTION public.${rpc}`);
    }

    expect(udhaarGivenSql).toContain('CREATE OR REPLACE FUNCTION public.record_udhaar_given');
    expect(udhaarGivenSql).toContain('REVOKE ALL ON FUNCTION public.record_udhaar_given');
    expect(udhaarGivenSql).toContain('GRANT EXECUTE ON FUNCTION public.record_udhaar_given');

    expect(rpcSql).toContain('SECURITY DEFINER');
    expect(rpcSql).toContain('FOR UPDATE');
    expect(rpcSql).toContain('idempotency_key is required');
    expect(rpcSql).toContain('negative_stock');
    expect(rpcSql).toContain('low_stock');
    expect(rpcSql).toContain('price_below_cost');
    expect(rpcSql).toContain('cost_price_changed');
  });

  it('seeds 10 items, 5 customers with two Ramesh entries, and uses RPCs for financial rows', () => {
    const expectedItems = [
      'Chawal',
      'Atta',
      'Tel',
      'Cheeni',
      'Namak',
      'Daal',
      'Chai Patti',
      'Doodh',
      'Biscuit',
      'Sabun',
    ];
    for (const item of expectedItems) {
      expect(seedSql).toContain(`'${item}'`);
    }

    expect(seedSql).toContain("'Ramesh Kumar'");
    expect(seedSql).toContain("'Ramesh Gupta'");
    expect(seedSql).toContain('INSERT INTO auth.identities');
    expect(seedSql).toContain('PERFORM public.confirm_bill');
    expect(seedSql).toContain('PERFORM public.record_udhaar_received');
    expect(seedSql).toContain('PERFORM public.record_expense');
    expect(seedSql).not.toMatch(/INSERT INTO public\.(bills|sale_items|purchases|ledger_entries)/i);
  });
});
