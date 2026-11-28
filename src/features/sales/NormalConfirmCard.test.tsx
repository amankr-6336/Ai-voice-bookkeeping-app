import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Customer, ExtractionResult, Item } from '../../types/database';
import { NormalConfirmCard } from './NormalConfirmCard';
import { createSaleDraftFromExtraction } from './normalModeService';

const mockTranscribeShopAudio = vi.fn();
const mockExtractEntryFromTranscript = vi.fn();
const mockConfirmNormalBill = vi.fn();
const mockSpeakHindi = vi.fn();

vi.mock('../voice/whisperService', () => ({
  transcribeShopAudio: (...args: unknown[]) => mockTranscribeShopAudio(...args),
}));

vi.mock('../voice/extractService', () => ({
  extractEntryFromTranscript: (...args: unknown[]) =>
    mockExtractEntryFromTranscript(...args),
}));

vi.mock('./normalModeService', async () => {
  const actual = await vi.importActual<typeof import('./normalModeService')>(
    './normalModeService',
  );
  return {
    ...actual,
    confirmNormalBill: (...args: unknown[]) => mockConfirmNormalBill(...args),
  };
});

vi.mock('../../lib/speech', () => ({
  speakHindi: (...args: unknown[]) => mockSpeakHindi(...args),
}));

class MockMediaRecorder {
  static isTypeSupported = () => true;
  state: RecordingState = 'inactive';
  mimeType = 'audio/webm';
  ondataavailable: ((event: BlobEvent) => void) | null = null;
  onstop: (() => void) | null = null;

  start() {
    this.state = 'recording';
  }

  stop() {
    this.state = 'inactive';
    this.ondataavailable?.({
      data: new Blob(['reply-bytes'], { type: 'audio/webm' }),
    } as BlobEvent);
    this.onstop?.();
  }
}

const ITEMS: Item[] = [
  {
    id: 'item-chawal',
    shop_id: 'shop-1',
    name: 'Chawal',
    aliases: ['चावल'],
    unit: 'kg',
    cost_price: 40,
    selling_price: 48,
    stock: 50,
    low_stock_threshold: 10,
    created_at: '2026-11-26T00:00:00Z',
  },
];

const CUSTOMERS: Customer[] = [
  {
    id: 'cust-1',
    shop_id: 'shop-1',
    name: 'Ramesh Kumar',
    phone: null,
    balance: 200,
    created_at: '2026-11-26T00:00:00Z',
  },
  {
    id: 'cust-2',
    shop_id: 'shop-1',
    name: 'Ramesh Gupta',
    phone: null,
    balance: 50,
    created_at: '2026-11-26T00:00:00Z',
  },
];

describe('NormalConfirmCard', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal('MediaRecorder', MockMediaRecorder);
    Object.defineProperty(globalThis.URL, 'createObjectURL', {
      configurable: true,
      value: vi.fn(() => 'blob:mock-reply'),
    });
    Object.defineProperty(globalThis.URL, 'revokeObjectURL', {
      configurable: true,
      value: vi.fn(),
    });
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: vi.fn(async () => ({
          getTracks: () => [{ stop: vi.fn() }],
        })),
      },
    });
  });

  it('resolves ambiguous customer, runs voice correction with previous context, and confirms on "haan"', async () => {
    const user = userEvent.setup();
    const onCorrected = vi.fn();
    const onConfirmed = vi.fn();

    const initialExtraction: ExtractionResult = {
      intent: 'sale',
      customer_name: 'Ramesh',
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
      confidence: 0.6,
      needs_clarification: 'Kaunsa Ramesh?',
    };

    const draft = createSaleDraftFromExtraction(initialExtraction, ITEMS, CUSTOMERS);

    const updatedExtraction: ExtractionResult = {
      ...initialExtraction,
      customer_name: 'Ramesh Kumar',
      items: [{ ...initialExtraction.items[0], quantity: 3 }],
      amount: 144,
      confidence: 0.94,
      needs_clarification: null,
    };

    mockTranscribeShopAudio
      .mockResolvedValueOnce({
        transcript: 'नहीं तीन किलो, रमेश कुमार',
        language: 'hi',
        prompt_items_count: 1,
        audio_path: 'shop-1/reply1.webm',
      })
      .mockResolvedValueOnce({
        transcript: 'हाँ',
        language: 'hi',
        prompt_items_count: 1,
        audio_path: 'shop-1/reply2.webm',
      });

    mockExtractEntryFromTranscript.mockResolvedValueOnce({
      model: 'claude-sonnet-4-20250514',
      extraction: updatedExtraction,
    });

    mockConfirmNormalBill.mockResolvedValueOnce({
      bill_id: 'bill-99',
      total: 144,
      payment_method: 'udhaar',
      warnings: [],
    });

    const { rerender } = render(
      <NormalConfirmCard
        shopId="shop-1"
        draft={draft}
        items={ITEMS}
        customers={CUSTOMERS}
        isOnline={true}
        onConfirmed={onConfirmed}
        onCorrected={onCorrected}
        onCancel={vi.fn()}
      />,
    );

    // Ambiguous Ramesh buttons shown
    expect(screen.getByRole('button', { name: 'Ramesh Kumar' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ramesh Gupta' })).toBeInTheDocument();

    // Speak correction: "nahi teen kilo, Ramesh Kumar"
    await user.click(screen.getByRole('button', { name: /बोलकर पक्का करें या बदलें/i }));
    await act(async () => {
      await user.click(screen.getByRole('button', { name: /बोलकर रुकें/i }));
    });

    await waitFor(() => {
      expect(mockExtractEntryFromTranscript).toHaveBeenCalledWith({
        shopId: 'shop-1',
        transcript: 'नहीं तीन किलो, रमेश कुमार',
        previousExtraction: initialExtraction,
      });
      expect(onCorrected).toHaveBeenCalledWith(updatedExtraction);
    });

    // Re-render with corrected draft
    const correctedDraft = createSaleDraftFromExtraction(
      updatedExtraction,
      ITEMS,
      CUSTOMERS,
    );
    rerender(
      <NormalConfirmCard
        shopId="shop-1"
        draft={correctedDraft}
        items={ITEMS}
        customers={CUSTOMERS}
        isOnline={true}
        onConfirmed={onConfirmed}
        onCorrected={onCorrected}
        onCancel={vi.fn()}
      />,
    );

    expect(screen.getAllByText('₹144')).toHaveLength(2);

    // Speak "हाँ" to confirm
    await user.click(screen.getByRole('button', { name: /बोलकर पक्का करें या बदलें/i }));
    await act(async () => {
      await user.click(screen.getByRole('button', { name: /बोलकर रुकें/i }));
    });

    await waitFor(() => {
      expect(mockConfirmNormalBill).toHaveBeenCalledWith(
        expect.objectContaining({
          shopId: 'shop-1',
          customerId: 'cust-1',
          paymentMethod: 'udhaar',
        }),
      );
      expect(onConfirmed).toHaveBeenCalledTimes(1);
    });
  });
});
