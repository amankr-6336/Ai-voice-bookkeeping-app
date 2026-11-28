export type EdgeFunctionErrorCode =
  | 'missing_api_key'
  | 'insufficient_quota'
  | 'not_deployed'
  | 'generic';

export class EdgeFunctionCallError extends Error {
  readonly code: EdgeFunctionErrorCode;
  readonly secretName: 'OPENAI_API_KEY' | 'ANTHROPIC_API_KEY';

  constructor(
    message: string,
    code: EdgeFunctionErrorCode,
    secretName: 'OPENAI_API_KEY' | 'ANTHROPIC_API_KEY',
  ) {
    super(message);
    this.name = 'EdgeFunctionCallError';
    this.code = code;
    this.secretName = secretName;
  }
}

export async function parseEdgeFunctionError(
  error: unknown,
  fallbackLabel: string,
  secretName: 'OPENAI_API_KEY' | 'ANTHROPIC_API_KEY',
): Promise<EdgeFunctionCallError> {
  let rawMessage =
    error instanceof Error ? error.message : String(error ?? 'Unknown error');
  let detailsText = '';

  const maybeContext =
    typeof error === 'object' && error !== null && 'context' in error
      ? (error as { context?: unknown }).context
      : undefined;

  if (maybeContext && typeof maybeContext === 'object' && 'text' in maybeContext) {
    try {
      const responseLike = maybeContext as Response;
      const bodyText =
        typeof responseLike.clone === 'function'
          ? await responseLike.clone().text()
          : await responseLike.text();

      if (bodyText) {
        try {
          const parsed = JSON.parse(bodyText) as {
            error?: string;
            details?: string;
            message?: string;
          };
          rawMessage = parsed.error || parsed.message || rawMessage;
          detailsText = parsed.details ?? '';
        } catch {
          detailsText = bodyText;
        }
      }
    } catch {
      // Fall back to error.message if response body cannot be read
    }
  }

  const combined = `${rawMessage} ${detailsText}`.toLowerCase();

  if (
    combined.includes('missing openai_api_key') ||
    combined.includes('missing anthropic_api_key')
  ) {
    return new EdgeFunctionCallError(
      `${secretName} सर्वर पर सेट नहीं है — कृपया Supabase Edge Function Secrets में जोड़ें। (${secretName} is not set.)`,
      'missing_api_key',
      secretName,
    );
  }

  if (
    combined.includes('insufficient_quota') ||
    combined.includes('credit_balance_exhausted') ||
    combined.includes('credit balance') ||
    combined.includes('exceeded your current quota')
  ) {
    return new EdgeFunctionCallError(
      `${secretName} के API क्रेडिट्स खत्म हो गए हैं — कृपया बिलिंग में क्रेडिट जोड़ें या नीचे लिखकर टेस्ट करें।`,
      'insufficient_quota',
      secretName,
    );
  }

  if (
    combined.includes('failed to send a request to the edge function') ||
    combined.includes('404')
  ) {
    return new EdgeFunctionCallError(
      `Edge Function उपलब्ध नहीं है — कृपया पहले Supabase पर deploy करें। (${rawMessage})`,
      'not_deployed',
      secretName,
    );
  }

  const detailSuffix = detailsText ? ` (${detailsText.slice(0, 140)})` : '';
  return new EdgeFunctionCallError(
    `${fallbackLabel}: ${rawMessage}${detailSuffix}`,
    'generic',
    secretName,
  );
}
