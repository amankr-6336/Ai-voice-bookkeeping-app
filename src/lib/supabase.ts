import { createClient, type SupabaseClient } from '@supabase/supabase-js';

interface RuntimeAppConfig {
  VITE_SUPABASE_URL?: string;
  VITE_SUPABASE_ANON_KEY?: string;
}

declare global {
  interface Window {
    __APP_CONFIG__?: RuntimeAppConfig;
  }
}

export const VOICE_AUDIO_BUCKET = 'voice-audio';

function getRuntimeEnv(): { url: string | undefined; anonKey: string | undefined } {
  const runtime = typeof window !== 'undefined' ? window.__APP_CONFIG__ : undefined;
  const url =
    (runtime?.VITE_SUPABASE_URL && runtime.VITE_SUPABASE_URL.trim()) ||
    (import.meta.env.VITE_SUPABASE_URL as string | undefined);
  const anonKey =
    (runtime?.VITE_SUPABASE_ANON_KEY && runtime.VITE_SUPABASE_ANON_KEY.trim()) ||
    (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined);
  return { url, anonKey };
}

export function isSupabaseConfigured(): boolean {
  const { url, anonKey } = getRuntimeEnv();
  return Boolean(
    url &&
      anonKey &&
      !anonKey.includes('your-supabase-anon-key'),
  );
}

let cachedClient: SupabaseClient | null = null;

export function getSupabaseClient(): SupabaseClient {
  if (!cachedClient) {
    const { url: runtimeUrl, anonKey: runtimeKey } = getRuntimeEnv();
    const url = runtimeUrl && runtimeUrl.length > 0 ? runtimeUrl : 'http://127.0.0.1:54321';
    const key = runtimeKey && runtimeKey.length > 0 ? runtimeKey : 'missing-anon-key';
    cachedClient = createClient(url, key, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    });
  }
  return cachedClient;
}

export function resetSupabaseClientForTests(): void {
  cachedClient = null;
}
