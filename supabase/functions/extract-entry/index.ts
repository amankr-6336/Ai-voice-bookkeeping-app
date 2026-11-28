import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';
import {
  handleExtractRequest,
  type ShopCustomerContext,
  type ShopItemContext,
} from './extractHandler.ts';

Deno.serve(async (req: Request) => {
  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
  const anthropicApiKey = Deno.env.get('ANTHROPIC_API_KEY') || undefined;
  const anthropicModel = Deno.env.get('ANTHROPIC_MODEL') || undefined;
  const openAiApiKey = Deno.env.get('OPENAI_API_KEY') || undefined;
  const openAiModel = Deno.env.get('OPENAI_EXTRACT_MODEL') || undefined;

  return handleExtractRequest(req, {
    anthropicApiKey,
    anthropicModel,
    openAiApiKey,
    openAiModel,
    authenticateAndLoadShopContext: async (authHeader, shopId) => {
      if (!authHeader) {
        return {
          authorized: false,
          errorStatus: 401,
          errorMessage: 'Missing Authorization header',
          items: [],
          customers: [],
        };
      }

      const supabase = createClient(supabaseUrl, supabaseAnonKey, {
        global: { headers: { Authorization: authHeader } },
      });

      const {
        data: { user },
        error: userError,
      } = await supabase.auth.getUser();

      if (userError || !user) {
        return {
          authorized: false,
          errorStatus: 401,
          errorMessage: 'Invalid or expired auth session',
          items: [],
          customers: [],
        };
      }

      const { data: shop, error: shopError } = await supabase
        .from('shops')
        .select('id')
        .eq('id', shopId)
        .eq('owner_id', user.id)
        .maybeSingle();

      if (shopError || !shop) {
        return {
          authorized: false,
          errorStatus: 403,
          errorMessage: 'Shop not found or unauthorized',
          items: [],
          customers: [],
        };
      }

      const [itemsRes, customersRes] = await Promise.all([
        supabase
          .from('items')
          .select('name, aliases, unit, cost_price, selling_price, stock')
          .eq('shop_id', shopId)
          .order('name', { ascending: true })
          .limit(200),
        supabase
          .from('customers')
          .select('name, phone, balance')
          .eq('shop_id', shopId)
          .order('name', { ascending: true })
          .limit(200),
      ]);

      if (itemsRes.error || customersRes.error) {
        return {
          authorized: false,
          errorStatus: 500,
          errorMessage: 'Failed to load shop context',
          items: [],
          customers: [],
        };
      }

      return {
        authorized: true,
        items: (itemsRes.data ?? []) as ShopItemContext[],
        customers: (customersRes.data ?? []) as ShopCustomerContext[],
      };
    },
  });
});
