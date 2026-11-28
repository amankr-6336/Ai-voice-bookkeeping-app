import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';
import {
  handleWhisperRequest,
  type ShopItemPromptRow,
} from './whisperHandler.ts';

Deno.serve(async (req: Request) => {
  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
  const openAiApiKey = Deno.env.get('OPENAI_API_KEY');

  return handleWhisperRequest(req, {
    openAiApiKey,
    authenticateAndLoadShopItems: async (authHeader, shopId) => {
      if (!authHeader) {
        return {
          authorized: false,
          errorStatus: 401,
          errorMessage: 'Missing Authorization header',
          items: [],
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
        };
      }

      const { data: items, error: itemsError } = await supabase
        .from('items')
        .select('name, aliases')
        .eq('shop_id', shopId)
        .order('name', { ascending: true })
        .limit(100);

      if (itemsError) {
        return {
          authorized: false,
          errorStatus: 500,
          errorMessage: 'Failed to load shop items for Whisper prompt',
          items: [],
        };
      }

      return {
        authorized: true,
        items: (items ?? []) as ShopItemPromptRow[],
        downloadAudio: async (audioPath: string) => {
          const { data, error } = await supabase.storage
            .from('voice-audio')
            .download(audioPath);
          if (error || !data) return null;
          return data;
        },
      };
    },
  });
});
