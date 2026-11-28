import { parseEdgeFunctionError } from '../../lib/edgeFunctionError';
import { getSupabaseClient, VOICE_AUDIO_BUCKET } from '../../lib/supabase';
import { buildVoiceAudioPath } from '../auth/authService';
import { getExtensionForMimeType } from './useAudioRecorder';

export interface TranscribeAudioInput {
  shopId: string;
  audioBlob: Blob;
  mimeType: string;
  uploadToBucket?: boolean;
}

export interface TranscribeAudioResult {
  transcript: string;
  language: string;
  prompt_items_count: number;
  audio_path: string | null;
}

export async function transcribeShopAudio(
  input: TranscribeAudioInput,
): Promise<TranscribeAudioResult> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new Error(
      'इंटरनेट बंद है। अभी ऑनलाइन होने पर ही ट्रांसक्रिप्शन चलता है। (Internet is offline.)',
    );
  }

  const supabase = getSupabaseClient();
  const ext = getExtensionForMimeType(input.mimeType);
  const fileName = `${Date.now()}-${crypto.randomUUID()}.${ext}`;
  let audioPath: string | null = null;

  if (input.uploadToBucket !== false) {
    const storagePath = buildVoiceAudioPath(input.shopId, fileName);
    const { error: uploadError } = await supabase.storage
      .from(VOICE_AUDIO_BUCKET)
      .upload(storagePath, input.audioBlob, {
        contentType: input.mimeType || 'audio/webm',
        upsert: false,
      });

    if (uploadError) {
      throw new Error(`ऑडियो सेव नहीं हुआ: ${uploadError.message}`);
    }
    audioPath = storagePath;
  }

  const formData = new FormData();
  formData.append('shop_id', input.shopId);
  formData.append('audio', input.audioBlob, fileName);
  if (audioPath) {
    formData.append('audio_path', audioPath);
  }

  const { data, error } = await supabase.functions.invoke<TranscribeAudioResult>(
    'whisper-transcribe',
    { body: formData },
  );

  if (error) {
    throw await parseEdgeFunctionError(
      error,
      'आवाज़ समझ नहीं आई (Whisper error)',
      'OPENAI_API_KEY',
    );
  }

  if (!data || typeof data.transcript !== 'string') {
    throw new Error('Whisper से सही जवाब नहीं मिला (Invalid transcription response)');
  }

  return data;
}
