import { describe, expect, it } from 'vitest';
import {
  EdgeFunctionCallError,
  parseEdgeFunctionError,
} from './edgeFunctionError';

describe('parseEdgeFunctionError', () => {
  it('detects missing OPENAI_API_KEY / ANTHROPIC_API_KEY secrets from Edge Function response', async () => {
    const res = new Response(
      JSON.stringify({ error: 'Server missing OPENAI_API_KEY secret' }),
      { status: 500, headers: { 'content-type': 'application/json' } },
    );

    const err = await parseEdgeFunctionError(
      { message: 'Edge Function returned a non-2xx status code', context: res },
      'Whisper error',
      'OPENAI_API_KEY',
    );

    expect(err).toBeInstanceOf(EdgeFunctionCallError);
    expect(err.code).toBe('missing_api_key');
    expect(err.secretName).toBe('OPENAI_API_KEY');
    expect(err.message).toContain('OPENAI_API_KEY');
    expect(err.message).toContain('सेट नहीं है');
  });

  it('detects exhausted billing credits from OpenAI/Anthropic error details', async () => {
    const res = new Response(
      JSON.stringify({
        error: 'Whisper transcription failed',
        details: '{"error":{"code":"credit_balance_exhausted"}}',
      }),
      { status: 502, headers: { 'content-type': 'application/json' } },
    );

    const err = await parseEdgeFunctionError(
      { message: 'Edge Function returned a non-2xx status code', context: res },
      'Whisper error',
      'OPENAI_API_KEY',
    );

    expect(err.code).toBe('insufficient_quota');
    expect(err.message).toContain('क्रेडिट्स खत्म');
  });
});
