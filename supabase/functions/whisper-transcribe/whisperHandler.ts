export interface ShopItemPromptRow {
  name: string;
  aliases?: string[] | null;
}

export interface WhisperRequestDeps {
  openAiApiKey: string | undefined;
  fetchImpl?: typeof fetch;
  authenticateAndLoadShopItems: (
    authHeader: string | null,
    shopId: string,
  ) => Promise<{
    authorized: boolean;
    errorStatus?: number;
    errorMessage?: string;
    items: ShopItemPromptRow[];
    downloadAudio?: (audioPath: string) => Promise<Blob | null>;
  }>;
}

export const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const MAX_PROMPT_CHARS = 750;

export function buildWhisperPrompt(items: ShopItemPromptRow[]): string {
  const terms: string[] = [];
  const seen = new Set<string>();

  for (const item of items) {
    const candidates = [item.name, ...(item.aliases ?? [])];
    for (const raw of candidates) {
      const clean = raw.trim();
      const key = clean.toLowerCase();
      if (!clean || seen.has(key)) continue;
      seen.add(key);
      terms.push(clean);
    }
  }

  if (terms.length === 0) {
    return 'Kirana shop Hindi Hinglish bookkeeping: chawal, atta, tel, cheeni, namak, udhaar, rupaye.';
  }

  const prefix = 'Kirana items and Hindi bookkeeping terms: ';
  let prompt = prefix;
  for (const term of terms) {
    const next = prompt === prefix ? term : `, ${term}`;
    if (prompt.length + next.length > MAX_PROMPT_CHARS) break;
    prompt += next;
  }
  return prompt;
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...CORS_HEADERS,
      'Content-Type': 'application/json',
    },
  });
}

export async function handleWhisperRequest(
  req: Request,
  deps: WhisperRequestDeps,
): Promise<Response> {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: CORS_HEADERS });
  }

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  if (!deps.openAiApiKey) {
    return jsonResponse(
      { error: 'Server missing OPENAI_API_KEY secret' },
      500,
    );
  }

  const authHeader = req.headers.get('Authorization');
  if (!authHeader) {
    return jsonResponse({ error: 'Missing Authorization header' }, 401);
  }

  const contentType = req.headers.get('content-type') ?? '';
  let shopId = '';
  let audioBlob: Blob | null = null;
  let audioFileName = 'recording.webm';
  let audioPath: string | null = null;

  try {
    if (contentType.includes('multipart/form-data')) {
      const form = await req.formData();
      const rawShopId = form.get('shop_id');
      shopId = typeof rawShopId === 'string' ? rawShopId.trim() : '';
      const rawPath = form.get('audio_path');
      audioPath = typeof rawPath === 'string' && rawPath.trim() ? rawPath.trim() : null;

      const fileField = form.get('audio');
      if (fileField instanceof Blob) {
        audioBlob = fileField;
        if ('name' in fileField && typeof fileField.name === 'string' && fileField.name) {
          audioFileName = fileField.name;
        }
      }
    } else {
      const payload = (await req.json()) as {
        shop_id?: unknown;
        audio_path?: unknown;
      };
      shopId = typeof payload.shop_id === 'string' ? payload.shop_id.trim() : '';
      audioPath =
        typeof payload.audio_path === 'string' && payload.audio_path.trim()
          ? payload.audio_path.trim()
          : null;
    }
  } catch {
    return jsonResponse({ error: 'Invalid request body' }, 400);
  }

  if (!shopId) {
    return jsonResponse({ error: 'shop_id is required' }, 400);
  }

  const authResult = await deps.authenticateAndLoadShopItems(authHeader, shopId);
  if (!authResult.authorized) {
    return jsonResponse(
      { error: authResult.errorMessage ?? 'Unauthorized shop access' },
      authResult.errorStatus ?? 403,
    );
  }

  if (!audioBlob && audioPath && authResult.downloadAudio) {
    if (!audioPath.startsWith(`${shopId}/`)) {
      return jsonResponse({ error: 'audio_path must belong to the shop' }, 403);
    }
    audioBlob = await authResult.downloadAudio(audioPath);
    const tail = audioPath.split('/').pop();
    if (tail) audioFileName = tail;
  }

  if (!audioBlob || audioBlob.size === 0) {
    return jsonResponse({ error: 'Non-empty audio file is required' }, 400);
  }

  const whisperPrompt = buildWhisperPrompt(authResult.items);
  const whisperForm = new FormData();
  whisperForm.append('file', audioBlob, audioFileName);
  whisperForm.append('model', 'whisper-1');
  whisperForm.append('language', 'hi');
  whisperForm.append('prompt', whisperPrompt);

  const fetchFn = deps.fetchImpl ?? fetch;
  const openAiResponse = await fetchFn('https://api.openai.com/v1/audio/transcriptions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${deps.openAiApiKey}`,
    },
    body: whisperForm,
  });

  if (!openAiResponse.ok) {
    const errText = await openAiResponse.text();
    return jsonResponse(
      {
        error: 'Whisper transcription failed',
        details: errText.slice(0, 300),
      },
      502,
    );
  }

  const whisperJson = (await openAiResponse.json()) as { text?: string };
  const transcript = (whisperJson.text ?? '').trim();

  return jsonResponse({
    transcript,
    language: 'hi',
    prompt_items_count: authResult.items.length,
    audio_path: audioPath,
  });
}
