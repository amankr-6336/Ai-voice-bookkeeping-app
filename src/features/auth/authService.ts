import { getSupabaseClient, VOICE_AUDIO_BUCKET } from '../../lib/supabase';
import type { Shop } from '../../types/database';

export interface CreateShopInput {
  ownerId: string;
  name: string;
  language?: string;
  upiId?: string | null;
}

export async function signInWithEmail(email: string, password: string) {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase.auth.signInWithPassword({
    email: email.trim(),
    password,
  });
  if (error) throw error;
  return data;
}

export async function signUpWithEmail(email: string, password: string) {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase.auth.signUp({
    email: email.trim(),
    password,
  });
  if (error) throw error;
  return data;
}

export async function sendPhoneOtp(phone: string) {
  const supabase = getSupabaseClient();
  const normalized = normalizeIndianPhone(phone);
  const { data, error } = await supabase.auth.signInWithOtp({
    phone: normalized,
  });
  if (error) throw error;
  return data;
}

export async function verifyPhoneOtp(phone: string, token: string) {
  const supabase = getSupabaseClient();
  const normalized = normalizeIndianPhone(phone);
  const { data, error } = await supabase.auth.verifyOtp({
    phone: normalized,
    token: token.trim(),
    type: 'sms',
  });
  if (error) throw error;
  return data;
}

export async function signOutUser() {
  const supabase = getSupabaseClient();
  const { error } = await supabase.auth.signOut();
  if (error) throw error;
}

export async function fetchOwnerShop(ownerId: string): Promise<Shop | null> {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase
    .from('shops')
    .select('id, owner_id, name, language, upi_id, created_at')
    .eq('owner_id', ownerId)
    .order('created_at', { ascending: true })
    .limit(1)
    .maybeSingle();

  if (error) throw error;
  return data as Shop | null;
}

export async function createOwnerShop(input: CreateShopInput): Promise<Shop> {
  const supabase = getSupabaseClient();
  const cleanName = input.name.trim();
  if (!cleanName) {
    throw new Error('दुकान का नाम ज़रूरी है (Shop name is required)');
  }

  const { data, error } = await supabase
    .from('shops')
    .insert({
      owner_id: input.ownerId,
      name: cleanName,
      language: input.language ?? 'hi',
      upi_id: input.upiId?.trim() || null,
    })
    .select('id, owner_id, name, language, upi_id, created_at')
    .single();

  if (error) throw error;
  return data as Shop;
}

export function buildVoiceAudioPath(shopId: string, fileName: string): string {
  const safeName = fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
  return `${shopId}/${safeName}`;
}

export async function listShopAudioCount(shopId: string): Promise<number> {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase.storage
    .from(VOICE_AUDIO_BUCKET)
    .list(shopId, { limit: 100 });

  if (error) throw error;
  return data?.length ?? 0;
}

export function normalizeIndianPhone(rawPhone: string): string {
  const cleaned = rawPhone.replace(/[\s()-]/g, '');
  if (cleaned.startsWith('+')) {
    return cleaned;
  }
  if (/^\d{10}$/.test(cleaned)) {
    return `+91${cleaned}`;
  }
  return cleaned;
}
