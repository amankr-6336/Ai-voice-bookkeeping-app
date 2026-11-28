export type ExtractionIntent =
  | 'add_stock'
  | 'sale'
  | 'udhaar_received'
  | 'expense'
  | 'query';

export type PaymentMethod = 'cash' | 'upi' | 'udhaar';

export type QueryType =
  | 'today_sales'
  | 'profit'
  | 'customer_balance'
  | 'stock_left'
  | 'expenses'
  | 'low_stock';

export interface ExtractionItem {
  name: string;
  quantity: number;
  unit: string;
  price_override: number | null;
  cost_price: number | null;
  selling_price: number | null;
}

export interface ExtractionResult {
  intent: ExtractionIntent;
  customer_name: string | null;
  items: ExtractionItem[];
  amount: number | null;
  payment_method: PaymentMethod | null;
  query_type: QueryType | null;
  confidence: number;
  needs_clarification: string | null;
}

export interface ShopItemContext {
  name: string;
  aliases?: string[] | null;
  unit: string;
  cost_price: number;
  selling_price: number;
  stock: number;
}

export interface ShopCustomerContext {
  name: string;
  phone?: string | null;
  balance?: number;
}

export interface ExtractRequestDeps {
  anthropicApiKey?: string;
  anthropicModel?: string;
  openAiApiKey?: string;
  openAiModel?: string;
  fetchImpl?: typeof fetch;
  authenticateAndLoadShopContext: (
    authHeader: string | null,
    shopId: string,
  ) => Promise<{
    authorized: boolean;
    errorStatus?: number;
    errorMessage?: string;
    items: ShopItemContext[];
    customers: ShopCustomerContext[];
  }>;
}

export const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const VALID_INTENTS: ReadonlySet<ExtractionIntent> = new Set([
  'add_stock',
  'sale',
  'udhaar_received',
  'expense',
  'query',
]);

const VALID_PAYMENT_METHODS: ReadonlySet<PaymentMethod> = new Set([
  'cash',
  'upi',
  'udhaar',
]);

const VALID_QUERY_TYPES: ReadonlySet<QueryType> = new Set([
  'today_sales',
  'profit',
  'customer_balance',
  'stock_left',
  'expenses',
  'low_stock',
]);

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...CORS_HEADERS,
      'Content-Type': 'application/json',
    },
  });
}

export function buildExtractionSystemPrompt(
  items: ShopItemContext[],
  customers: ShopCustomerContext[],
): string {
  const itemLines =
    items.length > 0
      ? items
          .map((item) => {
            const aliases =
              item.aliases && item.aliases.length > 0
                ? `aliases: [${item.aliases.join(', ')}]`
                : 'aliases: []';
            return `- ${item.name} (${aliases}, unit: ${item.unit}, cost: ${item.cost_price}, selling: ${item.selling_price}, stock: ${item.stock})`;
          })
          .join('\n')
      : '- (no items registered yet)';

  const customerLines =
    customers.length > 0
      ? customers.map((c) => `- ${c.name}`).join('\n')
      : '- (no customers registered yet)';

  return `You are a voice bookkeeping parser for an Indian kirana/medical shopkeeper speaking Hindi, Hinglish, or English (including Devanagari numerals like १, २, ५० and Hindi number words like ek, do, dhai, paanch, sau, hazaar).

Return ONLY a single valid JSON object matching this exact schema — no markdown, no code fences, no explanation:
{
  "intent": "add_stock | sale | udhaar_received | expense | query",
  "customer_name": string | null,
  "items": [{ "name": string, "quantity": number, "unit": string, "price_override": number | null, "cost_price": number | null, "selling_price": number | null }],
  "amount": number | null,
  "payment_method": "cash | upi | udhaar" | null,
  "query_type": "today_sales | profit | customer_balance | stock_left | expenses | low_stock" | null,
  "confidence": number,
  "needs_clarification": string | null
}

Shop catalog items:
${itemLines}

Shop customers:
${customerLines}

Rules:
1. Understand Hindi, Hinglish, and Devanagari numerals.
2. Match spoken item names to the shop's catalog items and aliases (e.g. "rice" or "चावल" -> "Chawal") and use the catalog's canonical item name and unit when matched.
3. If a spoken customer name matches multiple customers in the shop list (for example "Ramesh" matching both "Ramesh Kumar" and "Ramesh Gupta"), set needs_clarification (e.g. "Kaunsa Ramesh, Ramesh Kumar ya Ramesh Gupta?") and lower confidence.
4. NEVER invent an amount. Only extract an amount if spoken or directly calculable from clear item quantities and catalog/spoken prices.
5. Lower confidence (e.g. 0.3 to 0.65) whenever numbers, quantities, amounts, or item/customer names are unclear or ambiguous, and explain briefly in needs_clarification (in simple Hindi/Hinglish).
6. Defaults for sales: payment_method = "cash" unless "upi" or "udhaar/baaki/credit" is mentioned; customer_name = null for walk-in customers; quantity = 1 if omitted for a named item; selling_price from items.selling_price when matched; price_override = null unless the speaker specifies a custom price. Always express price_override as a PER-UNIT price (e.g. if speaker says "90 rupaye total" for 2 kg, set price_override = 45 and amount = 90).
7. For add_stock: extract item name, quantity, unit, cost_price (kharid), and selling_price (bechna) when mentioned.
8. For udhaar_received: set intent = "udhaar_received", customer_name, amount, items = [].
9. For expense: set intent = "expense", amount, items = [], customer_name = null.
10. For query: set intent = "query" and query_type to one of today_sales, profit, customer_balance, stock_left, expenses, low_stock (and customer_name or items if asking about a specific customer/item).`;
}

export function buildExtractionUserMessage(
  transcript: string,
  previousExtraction?: ExtractionResult | null,
): string {
  const cleanTranscript = transcript.trim();
  if (!previousExtraction) {
    return `Spoken transcript: "${cleanTranscript}"`;
  }

  return `Previous extracted entry (JSON):
${JSON.stringify(previousExtraction)}

Owner correction transcript: "${cleanTranscript}"

Update the previous extracted entry according to the owner's correction and return ONLY the updated JSON object.`;
}

function toFiniteNumberOrNull(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const num = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(num) ? num : null;
}

export function findAmbiguousCustomerMatches(
  customerName: string | null,
  customers: ShopCustomerContext[],
): ShopCustomerContext[] {
  if (!customerName || customers.length < 2) return [];
  const query = customerName.trim().toLowerCase();
  if (!query) return [];

  const exactMatches = customers.filter(
    (c) => c.name.trim().toLowerCase() === query,
  );
  if (exactMatches.length === 1) {
    return [];
  }

  const partialMatches = customers.filter((c) => {
    const full = c.name.trim().toLowerCase();
    const parts = full.split(/\s+/);
    return full.includes(query) || parts.some((part) => part === query);
  });

  return partialMatches.length > 1 ? partialMatches : [];
}

export function parseAndValidateExtraction(
  rawText: string,
  shopCustomers: ShopCustomerContext[] = [],
): ExtractionResult {
  let cleaned = rawText.trim();
  const fenceMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  if (fenceMatch && fenceMatch[1]) {
    cleaned = fenceMatch[1].trim();
  }

  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    cleaned = cleaned.slice(firstBrace, lastBrace + 1);
  }

  const parsed = JSON.parse(cleaned) as Record<string, unknown>;

  if (
    typeof parsed.intent !== 'string' ||
    !VALID_INTENTS.has(parsed.intent as ExtractionIntent)
  ) {
    throw new Error(`Invalid extraction intent: ${String(parsed.intent)}`);
  }
  const intent = parsed.intent as ExtractionIntent;

  const customerName =
    typeof parsed.customer_name === 'string' && parsed.customer_name.trim()
      ? parsed.customer_name.trim()
      : null;

  const rawItems = Array.isArray(parsed.items) ? parsed.items : [];
  const items: ExtractionItem[] = rawItems.map((entry) => {
    const item = (entry ?? {}) as Record<string, unknown>;
    const name = typeof item.name === 'string' ? item.name.trim() : '';
    if (!name) {
      throw new Error('Extracted item is missing name');
    }
    const parsedQty = toFiniteNumberOrNull(item.quantity);
    const quantity = parsedQty !== null && parsedQty > 0 ? parsedQty : 1;
    const unit =
      typeof item.unit === 'string' && item.unit.trim()
        ? item.unit.trim()
        : 'piece';

    return {
      name,
      quantity,
      unit,
      price_override: toFiniteNumberOrNull(item.price_override),
      cost_price: toFiniteNumberOrNull(item.cost_price),
      selling_price: toFiniteNumberOrNull(item.selling_price),
    };
  });

  const amount = toFiniteNumberOrNull(parsed.amount);

  let paymentMethod: PaymentMethod | null = null;
  if (
    typeof parsed.payment_method === 'string' &&
    VALID_PAYMENT_METHODS.has(parsed.payment_method as PaymentMethod)
  ) {
    paymentMethod = parsed.payment_method as PaymentMethod;
  } else if (intent === 'sale') {
    paymentMethod = 'cash';
  }

  let queryType: QueryType | null = null;
  if (
    typeof parsed.query_type === 'string' &&
    VALID_QUERY_TYPES.has(parsed.query_type as QueryType)
  ) {
    queryType = parsed.query_type as QueryType;
  }

  const rawConfidence = toFiniteNumberOrNull(parsed.confidence);
  let confidence =
    rawConfidence !== null ? Math.min(1, Math.max(0, rawConfidence)) : 0.5;

  let needsClarification =
    typeof parsed.needs_clarification === 'string' &&
    parsed.needs_clarification.trim()
      ? parsed.needs_clarification.trim()
      : null;

  const ambiguousMatches = findAmbiguousCustomerMatches(customerName, shopCustomers);
  if (ambiguousMatches.length > 1) {
    const options = ambiguousMatches.map((c) => c.name).join(' ya ');
    if (!needsClarification) {
      needsClarification = `Kaunsa ${customerName}: ${options}?`;
    }
    confidence = Math.min(confidence, 0.6);
  }

  return {
    intent,
    customer_name: customerName,
    items,
    amount,
    payment_method: paymentMethod,
    query_type: queryType,
    confidence,
    needs_clarification: needsClarification,
  };
}

export async function handleExtractRequest(
  req: Request,
  deps: ExtractRequestDeps,
): Promise<Response> {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: CORS_HEADERS });
  }

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  if (!deps.anthropicApiKey && !deps.openAiApiKey) {
    return jsonResponse(
      { error: 'Server missing ANTHROPIC_API_KEY or OPENAI_API_KEY secret' },
      500,
    );
  }

  const authHeader = req.headers.get('Authorization');
  if (!authHeader) {
    return jsonResponse({ error: 'Missing Authorization header' }, 401);
  }

  let shopId = '';
  let transcript = '';
  let previousExtraction: ExtractionResult | null = null;

  try {
    const body = (await req.json()) as {
      shop_id?: unknown;
      transcript?: unknown;
      previous_extraction?: unknown;
    };
    shopId = typeof body.shop_id === 'string' ? body.shop_id.trim() : '';
    transcript = typeof body.transcript === 'string' ? body.transcript.trim() : '';
    if (body.previous_extraction && typeof body.previous_extraction === 'object') {
      previousExtraction = body.previous_extraction as ExtractionResult;
    }
  } catch {
    return jsonResponse({ error: 'Invalid JSON request body' }, 400);
  }

  if (!shopId) {
    return jsonResponse({ error: 'shop_id is required' }, 400);
  }

  if (!transcript) {
    return jsonResponse({ error: 'transcript is required' }, 400);
  }

  const context = await deps.authenticateAndLoadShopContext(authHeader, shopId);
  if (!context.authorized) {
    return jsonResponse(
      { error: context.errorMessage ?? 'Unauthorized shop access' },
      context.errorStatus ?? 403,
    );
  }

  const systemPrompt = buildExtractionSystemPrompt(context.items, context.customers);
  const userMessage = buildExtractionUserMessage(transcript, previousExtraction);
  const fetchFn = deps.fetchImpl ?? fetch;

  let model = '';
  let textBlock = '';

  if (deps.anthropicApiKey) {
    model = deps.anthropicModel ?? 'claude-sonnet-4-20250514';
    const claudeResponse = await fetchFn('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': deps.anthropicApiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model,
        max_tokens: 1024,
        temperature: 0,
        system: systemPrompt,
        messages: [{ role: 'user', content: userMessage }],
      }),
    });

    if (!claudeResponse.ok) {
      const errText = await claudeResponse.text();
      return jsonResponse(
        {
          error: 'Claude extraction failed',
          details: errText.slice(0, 300),
        },
        502,
      );
    }

    const claudePayload = (await claudeResponse.json()) as {
      content?: Array<{ type?: string; text?: string }>;
    };

    textBlock = claudePayload.content?.find((c) => c.type === 'text')?.text ?? '';
    if (!textBlock) {
      return jsonResponse({ error: 'Empty response from Claude API' }, 502);
    }
  } else if (deps.openAiApiKey) {
    model = deps.openAiModel ?? 'gpt-4o-mini';
    const openAiResponse = await fetchFn('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${deps.openAiApiKey}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userMessage },
        ],
      }),
    });

    if (!openAiResponse.ok) {
      const errText = await openAiResponse.text();
      return jsonResponse(
        {
          error: 'OpenAI extraction failed',
          details: errText.slice(0, 300),
        },
        502,
      );
    }

    const openAiPayload = (await openAiResponse.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };

    textBlock = openAiPayload.choices?.[0]?.message?.content ?? '';
    if (!textBlock) {
      return jsonResponse({ error: 'Empty response from OpenAI API' }, 502);
    }
  }

  try {
    const extraction = parseAndValidateExtraction(textBlock, context.customers);
    return jsonResponse({
      extraction,
      model,
    });
  } catch (err) {
    return jsonResponse(
      {
        error: 'LLM returned invalid extraction JSON',
        details: err instanceof Error ? err.message : 'Parse error',
      },
      502,
    );
  }
}
