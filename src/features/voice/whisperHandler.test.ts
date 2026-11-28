// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import {
  buildWhisperPrompt,
  handleWhisperRequest,
} from '../../../supabase/functions/whisper-transcribe/whisperHandler.ts';

describe('whisper-transcribe Edge Function handler', () => {
  it('builds a deduplicated Whisper prompt from shop item names and aliases', () => {
    const prompt = buildWhisperPrompt([
      { name: 'Chawal', aliases: ['चावल', 'rice', 'chawal'] },
      { name: 'Atta', aliases: ['आटा'] },
    ]);

    expect(prompt).toContain('Chawal');
    expect(prompt).toContain('चावल');
    expect(prompt).toContain('rice');
    expect(prompt).toContain('Atta');
    expect(prompt.match(/chawal/gi)?.length).toBe(1);
  });

  it('rejects requests without Authorization header', async () => {
    const req = new Request('http://localhost/whisper-transcribe', {
      method: 'POST',
      body: JSON.stringify({ shop_id: 'shop-1' }),
      headers: { 'content-type': 'application/json' },
    });

    const res = await handleWhisperRequest(req, {
      openAiApiKey: 'test-key',
      authenticateAndLoadShopItems: vi.fn(),
    });

    expect(res.status).toBe(401);
  });

  it('rejects requests for a shop the user does not own', async () => {
    const form = new FormData();
    form.append('shop_id', 'shop-other');
    form.append('audio', new Blob(['audio-bytes'], { type: 'audio/webm' }), 'clip.webm');

    const req = new Request('http://localhost/whisper-transcribe', {
      method: 'POST',
      headers: { Authorization: 'Bearer token' },
      body: form,
    });

    const res = await handleWhisperRequest(req, {
      openAiApiKey: 'test-key',
      authenticateAndLoadShopItems: async () => ({
        authorized: false,
        errorStatus: 403,
        errorMessage: 'Unauthorized shop access',
        items: [],
      }),
    });

    expect(res.status).toBe(403);
  });

  it('calls OpenAI Whisper API with model whisper-1, language hi, and shop item prompt', async () => {
    const form = new FormData();
    form.append('shop_id', 'shop-1');
    form.append('audio', new Blob(['fake-webm'], { type: 'audio/webm' }), 'clip.webm');

    const req = new Request('http://localhost/whisper-transcribe', {
      method: 'POST',
      headers: { Authorization: 'Bearer user-jwt' },
      body: form,
    });

    let capturedUrl = '';
    let capturedAuth = '';
    const capturedFields: Record<string, string> = {};

    const mockFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      capturedUrl = String(input);
      capturedAuth = (init?.headers as Record<string, string>)?.Authorization ?? '';
      const bodyForm = init?.body as FormData;
      capturedFields.model = String(bodyForm.get('model'));
      capturedFields.language = String(bodyForm.get('language'));
      capturedFields.prompt = String(bodyForm.get('prompt'));
      return new Response(JSON.stringify({ text: 'रमेश को दो किलो चावल उधार दिया' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    const res = await handleWhisperRequest(req, {
      openAiApiKey: 'sk-secret-test',
      fetchImpl: mockFetch as unknown as typeof fetch,
      authenticateAndLoadShopItems: async () => ({
        authorized: true,
        items: [
          { name: 'Chawal', aliases: ['चावल', 'rice'] },
          { name: 'Cheeni', aliases: ['चीनी'] },
        ],
      }),
    });

    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      transcript: string;
      language: string;
      prompt_items_count: number;
    };
    expect(body.transcript).toBe('रमेश को दो किलो चावल उधार दिया');
    expect(body.language).toBe('hi');
    expect(body.prompt_items_count).toBe(2);

    expect(capturedUrl).toBe('https://api.openai.com/v1/audio/transcriptions');
    expect(capturedAuth).toBe('Bearer sk-secret-test');
    expect(capturedFields.model).toBe('whisper-1');
    expect(capturedFields.language).toBe('hi');
    expect(capturedFields.prompt).toContain('Chawal');
    expect(capturedFields.prompt).toContain('Cheeni');
  });

  it('blocks audio_path outside the authenticated shop folder', async () => {
    const req = new Request('http://localhost/whisper-transcribe', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer user-jwt',
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        shop_id: 'shop-1',
        audio_path: 'shop-2/stolen.webm',
      }),
    });

    const res = await handleWhisperRequest(req, {
      openAiApiKey: 'sk-secret-test',
      authenticateAndLoadShopItems: async () => ({
        authorized: true,
        items: [],
        downloadAudio: vi.fn(),
      }),
    });

    expect(res.status).toBe(403);
  });
});
