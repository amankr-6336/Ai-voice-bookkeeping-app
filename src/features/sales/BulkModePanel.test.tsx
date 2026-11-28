import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Customer, Item } from '../../types/database';
import { BulkModePanel } from './BulkModePanel';

const mockTranscribeShopAudio = vi.fn();
const mockExtractEntryFromTranscript = vi.fn();
const mockFetchPendingBulkDraft = vi.fn();
const mockSaveBulkDraftToStaging = vi.fn();
const mockUpdateBulkStagingStatus = vi.fn();
const mockConfirmBulkBill = vi.fn();
const mockSpeakHindi = vi.fn();

vi.mock('../voice/whisperService', () => ({
  transcribeShopAudio: (...args: unknown[]) => mockTranscribeShopAudio(...args),
}));

vi.mock('../voice/extractService', () => ({
  extractEntryFromTranscript: (...args: unknown[]) =>
    mockExtractEntryFromTranscript(...args),
}));

vi.mock('./bulkModeService', async () => {
  const actual = await vi.importActual<typeof import('./bulkModeService')>(
    './bulkModeService',
  );
  return {
    ...actual,
    fetchPendingBulkDraft: (...args: unknown[]) => mockFetchPendingBulkDraft(...args),
    saveBulkDraftToStaging: (...args: unknown[]) => mockSaveBulkDraftToStaging(...args),
    updateBulkStagingStatus: (...args: unknown[]) =>
      mockUpdateBulkStagingStatus(...args),
    confirmBulkBill: (...args: unknown[]) => mockConfirmBulkBill(...args),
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
      data: new Blob(['bulk-voice'], { type: 'audio/webm' }),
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
  {
    id: 'item-tel',
    shop_id: 'shop-1',
    name: 'Tel',
    aliases: ['तेल'],
    unit: 'litre',
    cost_price: 125,
    selling_price: 145,
    stock: 20,
    low_stock_threshold: 5,
    created_at: '2026-11-26T00:00:00Z',
  },
];

const CUSTOMERS: Customer[] = [
  {
    id: 'c1',
    shop_id: 'shop-1',
    name: 'Sharma Ji',
    phone: null,
    balance: 100,
    created_at: '2026-11-26T00:00:00Z',
  },
];

describe('BulkModePanel', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockFetchPendingBulkDraft.mockResolvedValue(null);
    mockSaveBulkDraftToStaging.mockResolvedValue('stg-draft-1');
    mockUpdateBulkStagingStatus.mockResolvedValue(undefined);

    vi.stubGlobal('MediaRecorder', MockMediaRecorder);
    Object.defineProperty(globalThis.URL, 'createObjectURL', {
      configurable: true,
      value: vi.fn(() => 'blob:mock-bulk'),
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

  it('collects multiple spoken items, highlights problem lines, confirms per product, finishes on "bas", and confirms bill', async () => {
    const user = userEvent.setup();
    const onBillConfirmed = vi.fn();

    mockTranscribeShopAudio
      .mockResolvedValueOnce({
        transcript: 'चावल 2 किलो, तेल 1 लीटर 100 रुपये',
        language: 'hi',
        prompt_items_count: 2,
        audio_path: 'shop-1/b1.webm',
      })
      .mockResolvedValueOnce({
        transcript: 'हाँ',
        language: 'hi',
        prompt_items_count: 2,
        audio_path: 'shop-1/b2.webm',
      })
      .mockResolvedValueOnce({
        transcript: 'बस',
        language: 'hi',
        prompt_items_count: 2,
        audio_path: 'shop-1/b3.webm',
      });

    mockExtractEntryFromTranscript.mockResolvedValueOnce({
      model: 'claude-sonnet-4-20250514',
      extraction: {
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
          {
            name: 'Tel',
            quantity: 1,
            unit: 'litre',
            price_override: 100, // below cost 125!
            cost_price: 125,
            selling_price: 145,
          },
        ],
        amount: 196,
        payment_method: 'cash',
        query_type: null,
        confidence: 0.9,
        needs_clarification: null,
      },
    });

    mockConfirmBulkBill.mockResolvedValueOnce({
      bill_id: 'bill-bulk-99',
      total: 96,
      payment_method: 'cash',
      warnings: [],
    });

    render(
      <BulkModePanel
        shopId="shop-1"
        items={ITEMS}
        customers={CUSTOMERS}
        isOnline={true}
        onBillConfirmed={onBillConfirmed}
      />,
    );

    await user.click(screen.getByRole('button', { name: /थोक बिल शुरू करें/i }));

    // Speak items
    await user.click(screen.getByRole('button', { name: /सामान बोलें/i }));
    await act(async () => {
      await user.click(screen.getByRole('button', { name: /बोलना रोकें/i }));
    });

    expect(await screen.findByText('Chawal')).toBeInTheDocument();
    expect(screen.getByText('Tel')).toBeInTheDocument();
    expect(screen.getByText(/खरीद भाव ₹125 से कम/i)).toBeInTheDocument();

    // Speak "हाँ" -> confirms Chawal (first unconfirmed line), leaving Tel unconfirmed!
    await user.click(screen.getByRole('button', { name: /सामान बोलें/i }));
    await act(async () => {
      await user.click(screen.getByRole('button', { name: /बोलना रोकें/i }));
    });

    await waitFor(() => {
      expect(screen.getByText(/पक्का कुल: ₹96/i)).toBeInTheDocument();
    });

    // Speak "बस" -> moves to Finish/Payment screen
    await user.click(screen.getByRole('button', { name: /सामान बोलें/i }));
    await act(async () => {
      await user.click(screen.getByRole('button', { name: /बोलना रोकें/i }));
    });

    expect(await screen.findByText(/1 सामान पक्के नहीं हैं/i)).toBeInTheDocument();
    expect(screen.getByText('₹96')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /बिल सेव करें/i }));

    await waitFor(() => {
      expect(mockConfirmBulkBill).toHaveBeenCalledTimes(1);
      expect(mockUpdateBulkStagingStatus).toHaveBeenCalledWith(
        'shop-1',
        'stg-draft-1',
        'confirmed',
      );
      expect(onBillConfirmed).toHaveBeenCalledTimes(1);
    });
  });
});
