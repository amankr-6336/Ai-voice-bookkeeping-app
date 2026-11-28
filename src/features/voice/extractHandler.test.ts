// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import {
  buildExtractionSystemPrompt,
  buildExtractionUserMessage,
  handleExtractRequest,
  parseAndValidateExtraction,
  type ShopCustomerContext,
  type ShopItemContext,
} from '../../../supabase/functions/extract-entry/extractHandler.ts';

const DEMO_ITEMS: ShopItemContext[] = [
  {
    name: 'Chawal',
    aliases: ['चावल', 'rice'],
    unit: 'kg',
    cost_price: 40,
    selling_price: 48,
    stock: 50,
  },
  {
    name: 'Tel',
    aliases: ['तेल', 'oil'],
    unit: 'litre',
    cost_price: 125,
    selling_price: 145,
    stock: 20,
  },
];

const DEMO_CUSTOMERS: ShopCustomerContext[] = [
  { name: 'Ramesh Kumar', balance: 450 },
  { name: 'Ramesh Gupta', balance: 120 },
  { name: 'Sharma Ji', balance: 0 },
];

describe('extract-entry Edge Function handler', () => {
  it('includes catalog items, aliases, and customers in system prompt', () => {
    const prompt = buildExtractionSystemPrompt(DEMO_ITEMS, DEMO_CUSTOMERS);
    expect(prompt).toContain('Chawal');
    expect(prompt).toContain('चावल, rice');
    expect(prompt).toContain('Ramesh Kumar');
    expect(prompt).toContain('Ramesh Gupta');
    expect(prompt).toContain('Devanagari numerals');
  });

  it('builds user message with previous extraction context for corrections', () => {
    const msg = buildExtractionUserMessage('nahi teen kilo', {
      intent: 'sale',
      customer_name: 'Ramesh Kumar',
      items: [
        {
          name: 'Chawal',
          quantity: 2,
          unit: 'kg',
          price_override: null,
          cost_price: 40,
          selling_price: 48,
        },
      ],
      amount: 96,
      payment_method: 'udhaar',
      query_type: null,
      confidence: 0.92,
      needs_clarification: null,
    });

    expect(msg).toContain('Previous extracted entry');
    expect(msg).toContain('nahi teen kilo');
    expect(msg).toContain('"quantity":2');
  });

  it('parses fenced JSON, applies defaults, and flags ambiguous customer names', () => {
    const raw = `\`\`\`json
    {
      "intent": "sale",
      "customer_name": "Ramesh",
      "items": [{ "name": "Chawal", "quantity": 2, "unit": "kg", "price_override": null, "cost_price": null, "selling_price": 48 }],
      "amount": 96,
      "payment_method": null,
      "query_type": null,
      "confidence": 0.95,
      "needs_clarification": null
    }
    \`\`\``;

    const result = parseAndValidateExtraction(raw, DEMO_CUSTOMERS);
    expect(result.intent).toBe('sale');
    expect(result.payment_method).toBe('cash');
    expect(result.confidence).toBeLessThanOrEqual(0.6);
    expect(result.needs_clarification).toContain('Ramesh Kumar');
    expect(result.needs_clarification).toContain('Ramesh Gupta');
  });

  it('does not flag ambiguity when customer name uniquely matches', () => {
    const raw = JSON.stringify({
      intent: 'udhaar_received',
      customer_name: 'Ramesh Kumar',
      items: [],
      amount: 300,
      payment_method: null,
      query_type: null,
      confidence: 0.94,
      needs_clarification: null,
    });

    const result = parseAndValidateExtraction(raw, DEMO_CUSTOMERS);
    expect(result.needs_clarification).toBeNull();
    expect(result.confidence).toBe(0.94);
    expect(result.amount).toBe(300);
  });

  it('rejects unauthenticated or missing-transcript requests', async () => {
    const unauthReq = new Request('http://localhost/extract-entry', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ shop_id: 'shop-1', transcript: 'chawal 2 kilo' }),
    });
    const unauthRes = await handleExtractRequest(unauthReq, {
      anthropicApiKey: 'sk-ant-test',
      authenticateAndLoadShopContext: vi.fn(),
    });
    expect(unauthRes.status).toBe(401);

    const emptyReq = new Request('http://localhost/extract-entry', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer jwt',
        'content-type': 'application/json',
      },
      body: JSON.stringify({ shop_id: 'shop-1', transcript: '   ' }),
    });
    const emptyRes = await handleExtractRequest(emptyReq, {
      anthropicApiKey: 'sk-ant-test',
      authenticateAndLoadShopContext: vi.fn(),
    });
    expect(emptyRes.status).toBe(400);
  });

  it('calls Claude API with x-api-key and returns validated JSON matching schema', async () => {
    const req = new Request('http://localhost/extract-entry', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer user-jwt',
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        shop_id: 'shop-1',
        transcript: 'चाय पत्ती का खर्च 150 रुपये',
      }),
    });

    let capturedUrl = '';
    let capturedKey = '';
    let capturedPayload: Record<string, unknown> = {};

    const mockFetch = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      capturedUrl = String(url);
      capturedKey = (init?.headers as Record<string, string>)['x-api-key'] ?? '';
      capturedPayload = JSON.parse(String(init?.body)) as Record<string, unknown>;

      return new Response(
        JSON.stringify({
          content: [
            {
              type: 'text',
              text: JSON.stringify({
                intent: 'expense',
                customer_name: null,
                items: [],
                amount: 150,
                payment_method: null,
                query_type: null,
                confidence: 0.91,
                needs_clarification: null,
              }),
            },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    });

    const res = await handleExtractRequest(req, {
      anthropicApiKey: 'sk-ant-secret',
      fetchImpl: mockFetch as unknown as typeof fetch,
      authenticateAndLoadShopContext: async () => ({
        authorized: true,
        items: DEMO_ITEMS,
        customers: DEMO_CUSTOMERS,
      }),
    });

    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      extraction: { intent: string; amount: number; confidence: number };
      model: string;
    };
    expect(body.extraction.intent).toBe('expense');
    expect(body.extraction.amount).toBe(150);
    expect(body.extraction.confidence).toBe(0.91);

    expect(capturedUrl).toBe('https://api.anthropic.com/v1/messages');
    expect(capturedKey).toBe('sk-ant-secret');
    expect(capturedPayload.temperature).toBe(0);
  });

  it('falls back to OpenAI Chat Completions when only OPENAI_API_KEY is configured', async () => {
    const req = new Request('http://localhost/extract-entry', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer user-jwt',
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        shop_id: 'shop-1',
        transcript: 'दो किलो चावल नकद',
      }),
    });

    let capturedUrl = '';
    let capturedAuth = '';
    let capturedPayload: Record<string, unknown> = {};

    const mockFetch = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      capturedUrl = String(url);
      capturedAuth = (init?.headers as Record<string, string>).Authorization ?? '';
      capturedPayload = JSON.parse(String(init?.body)) as Record<string, unknown>;

      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  intent: 'sale',
                  customer_name: null,
                  items: [
                    {
                      name: 'Chawal',
                      quantity: 2,
                      unit: 'kg',
                      price_override: null,
                      cost_price: 40,
                      selling_price: 48,
                    },
                  ],
                  amount: 96,
                  payment_method: 'cash',
                  query_type: null,
                  confidence: 0.92,
                  needs_clarification: null,
                }),
              },
            },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    });

    const res = await handleExtractRequest(req, {
      openAiApiKey: 'sk-openai-only',
      fetchImpl: mockFetch as unknown as typeof fetch,
      authenticateAndLoadShopContext: async () => ({
        authorized: true,
        items: DEMO_ITEMS,
        customers: DEMO_CUSTOMERS,
      }),
    });

    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      extraction: { intent: string; amount: number };
      model: string;
    };
    expect(body.extraction.intent).toBe('sale');
    expect(body.extraction.amount).toBe(96);
    expect(body.model).toBe('gpt-4o-mini');
    expect(capturedUrl).toBe('https://api.openai.com/v1/chat/completions');
    expect(capturedAuth).toBe('Bearer sk-openai-only');
    expect(capturedPayload.model).toBe('gpt-4o-mini');
  });
});
