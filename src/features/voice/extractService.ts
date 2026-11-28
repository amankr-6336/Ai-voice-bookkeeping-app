import { parseEdgeFunctionError } from '../../lib/edgeFunctionError';
import { getSupabaseClient } from '../../lib/supabase';
import type { ExtractionResult } from '../../types/database';

export interface ExtractEntryInput {
  shopId: string;
  transcript: string;
  previousExtraction?: ExtractionResult | null;
}

export interface ExtractEntryResponse {
  extraction: ExtractionResult;
  model: string;
}

export async function extractEntryFromTranscript(
  input: ExtractEntryInput,
): Promise<ExtractEntryResponse> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new Error(
      'इंटरनेट बंद है। ऑनलाइन होने पर ही एंट्री समझी जा सकेगी। (Internet is offline.)',
    );
  }

  const cleanTranscript = input.transcript.trim();
  if (!cleanTranscript) {
    throw new Error('खाली आवाज़ मिली। कृपया फिर से बोलें। (Empty transcript.)');
  }

  const supabase = getSupabaseClient();
  const { data, error } = await supabase.functions.invoke<ExtractEntryResponse>(
    'extract-entry',
    {
      body: {
        shop_id: input.shopId,
        transcript: cleanTranscript,
        previous_extraction: input.previousExtraction ?? null,
      },
    },
  );

  if (error) {
    throw await parseEdgeFunctionError(
      error,
      'एंट्री समझने में त्रुटि (Claude error)',
      'ANTHROPIC_API_KEY',
    );
  }

  if (!data || !data.extraction || typeof data.extraction.intent !== 'string') {
    throw new Error('AI से सही JSON जवाब नहीं मिला (Invalid extraction response)');
  }

  return data;
}
