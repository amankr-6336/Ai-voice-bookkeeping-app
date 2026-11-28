import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildVoiceAudioPath,
  createOwnerShop,
  normalizeIndianPhone,
} from './authService';

const mockSingle = vi.fn();
const mockSelect = vi.fn(() => ({ single: mockSingle }));
const mockInsert = vi.fn(() => ({ select: mockSelect }));
const mockFrom = vi.fn(() => ({ insert: mockInsert }));

vi.mock('../../lib/supabase', () => ({
  VOICE_AUDIO_BUCKET: 'voice-audio',
  getSupabaseClient: () => ({
    from: mockFrom,
  }),
  isSupabaseConfigured: () => true,
}));

describe('authService helpers', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('normalizes 10-digit Indian phone numbers to +91 format', () => {
    expect(normalizeIndianPhone('9876543210')).toBe('+919876543210');
    expect(normalizeIndianPhone('98765 43210')).toBe('+919876543210');
    expect(normalizeIndianPhone('+919876543210')).toBe('+919876543210');
  });

  it('builds shop-scoped storage paths for voice-audio bucket RLS', () => {
    const path = buildVoiceAudioPath('22222222-2222-4222-8222-222222222222', 'clip 1.webm');
    expect(path).toBe('22222222-2222-4222-8222-222222222222/clip_1.webm');
  });

  it('rejects empty shop names before hitting Supabase', async () => {
    await expect(
      createOwnerShop({ ownerId: 'u1', name: '   ' }),
    ).rejects.toThrow(/Shop name is required/);
    expect(mockFrom).not.toHaveBeenCalled();
  });

  it('creates an owner shop with trimmed fields', async () => {
    mockSingle.mockResolvedValueOnce({
      data: {
        id: 'shop-1',
        owner_id: 'u1',
        name: 'Sharma Kirana',
        language: 'hi',
        upi_id: 'sharma@upi',
        created_at: '2026-11-26T00:00:00Z',
      },
      error: null,
    });

    const shop = await createOwnerShop({
      ownerId: 'u1',
      name: '  Sharma Kirana  ',
      language: 'hi',
      upiId: ' sharma@upi ',
    });

    expect(mockFrom).toHaveBeenCalledWith('shops');
    expect(mockInsert).toHaveBeenCalledWith({
      owner_id: 'u1',
      name: 'Sharma Kirana',
      language: 'hi',
      upi_id: 'sharma@upi',
    });
    expect(shop.id).toBe('shop-1');
  });
});
