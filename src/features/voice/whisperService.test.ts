import { beforeEach, describe, expect, it, vi } from 'vitest';
import { transcribeShopAudio } from './whisperService';

const mockUpload = vi.fn();
const mockInvoke = vi.fn();

vi.mock('../../lib/supabase', () => ({
  VOICE_AUDIO_BUCKET: 'voice-audio',
  getSupabaseClient: () => ({
    storage: {
      from: () => ({
        upload: mockUpload,
      }),
    },
    functions: {
      invoke: mockInvoke,
    },
  }),
}));

describe('whisperService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Object.defineProperty(navigator, 'onLine', {
      configurable: true,
      value: true,
    });
  });

  it('fails fast with clear message when offline', async () => {
    Object.defineProperty(navigator, 'onLine', {
      configurable: true,
      value: false,
    });

    await expect(
      transcribeShopAudio({
        shopId: 'shop-1',
        audioBlob: new Blob(['abc'], { type: 'audio/webm' }),
        mimeType: 'audio/webm',
      }),
    ).rejects.toThrow(/ऑनलाइन|offline/i);

    expect(mockUpload).not.toHaveBeenCalled();
    expect(mockInvoke).not.toHaveBeenCalled();
  });

  it('uploads audio to voice-audio bucket and invokes whisper-transcribe', async () => {
    mockUpload.mockResolvedValueOnce({ error: null });
    mockInvoke.mockResolvedValueOnce({
      data: {
        transcript: 'दो किलो आटा',
        language: 'hi',
        prompt_items_count: 10,
        audio_path: 'shop-1/clip.webm',
      },
      error: null,
    });

    const res = await transcribeShopAudio({
      shopId: 'shop-1',
      audioBlob: new Blob(['audio-data'], { type: 'audio/webm' }),
      mimeType: 'audio/webm',
    });

    expect(mockUpload).toHaveBeenCalledTimes(1);
    const [uploadedPath] = mockUpload.mock.calls[0] as [string];
    expect(uploadedPath).toMatch(/^shop-1\/.*\.webm$/);

    expect(mockInvoke).toHaveBeenCalledWith(
      'whisper-transcribe',
      expect.objectContaining({ body: expect.any(FormData) }),
    );
    expect(res.transcript).toBe('दो किलो आटा');
  });
});
