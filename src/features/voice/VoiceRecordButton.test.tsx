import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { EdgeFunctionCallError } from '../../lib/edgeFunctionError';
import { VoiceRecordButton } from './VoiceRecordButton';

const mockTranscribeShopAudio = vi.fn();
const mockExtractEntryFromTranscript = vi.fn();
const mockEnqueueOfflineAudio = vi.fn();

vi.mock('./whisperService', () => ({
  transcribeShopAudio: (...args: unknown[]) => mockTranscribeShopAudio(...args),
}));

vi.mock('./extractService', () => ({
  extractEntryFromTranscript: (...args: unknown[]) =>
    mockExtractEntryFromTranscript(...args),
}));

vi.mock('../offline/offlineQueueStore', () => ({
  enqueueOfflineAudio: (...args: unknown[]) => mockEnqueueOfflineAudio(...args),
}));

class MockMediaRecorder {
  static isTypeSupported = () => true;
  state: RecordingState = 'inactive';
  mimeType = 'audio/webm';
  ondataavailable: ((event: BlobEvent) => void) | null = null;
  onstop: (() => void) | null = null;
  onerror: (() => void) | null = null;

  start() {
    this.state = 'recording';
  }

  stop() {
    this.state = 'inactive';
    this.ondataavailable?.({
      data: new Blob(['voice-bytes'], { type: 'audio/webm' }),
    } as BlobEvent);
    this.onstop?.();
  }
}

describe('VoiceRecordButton', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockEnqueueOfflineAudio.mockResolvedValue({ id: 'offline-1' });
    Object.defineProperty(navigator, 'onLine', {
      configurable: true,
      value: true,
    });
    vi.stubGlobal('MediaRecorder', MockMediaRecorder);
    Object.defineProperty(globalThis.URL, 'createObjectURL', {
      configurable: true,
      value: vi.fn(() => 'blob:mock-audio'),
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

  it('records locally into IndexedDB offline queue when offline', async () => {
    const user = userEvent.setup();
    const onOfflineQueued = vi.fn();
    Object.defineProperty(navigator, 'onLine', {
      configurable: true,
      value: false,
    });

    render(
      <VoiceRecordButton
        shopId="shop-1"
        isOnline={false}
        onOfflineQueued={onOfflineQueued}
      />,
    );

    const btn = screen.getByRole('button', { name: /बोलने के लिए माइक दबाएं/i });
    expect(btn).toBeEnabled();

    await user.click(btn);
    await act(async () => {
      await user.click(screen.getByRole('button', { name: /रिकॉर्डिंग रोकें/i }));
    });

    await waitFor(() => {
      expect(mockEnqueueOfflineAudio).toHaveBeenCalledWith(
        expect.objectContaining({
          shopId: 'shop-1',
          mode: 'normal',
        }),
      );
      expect(onOfflineQueued).toHaveBeenCalledTimes(1);
    });
    expect(mockTranscribeShopAudio).not.toHaveBeenCalled();
    expect(await screen.findByText(/लोकल सेव हुआ/i)).toBeInTheDocument();
  });

  it('records audio, stops, invokes Whisper + Claude extraction, and displays preview when online', async () => {
    const user = userEvent.setup();
    const onTranscribed = vi.fn();
    const onExtracted = vi.fn();

    mockTranscribeShopAudio.mockResolvedValueOnce({
      transcript: 'चावल दो किलो नकद',
      language: 'hi',
      prompt_items_count: 10,
      audio_path: 'shop-1/test.webm',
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
        ],
        amount: 96,
        payment_method: 'cash',
        query_type: null,
        confidence: 0.94,
        needs_clarification: null,
      },
    });

    render(
      <VoiceRecordButton
        shopId="shop-1"
        isOnline={true}
        onTranscribed={onTranscribed}
        onExtracted={onExtracted}
      />,
    );

    const startBtn = screen.getByRole('button', { name: /बोलने के लिए माइक दबाएं/i });
    await user.click(startBtn);

    expect(await screen.findByText(/सुन रहे हैं/i)).toBeInTheDocument();

    const stopBtn = screen.getByRole('button', { name: /रिकॉर्डिंग रोकें/i });
    await act(async () => {
      await user.click(stopBtn);
    });

    await waitFor(() => {
      expect(mockTranscribeShopAudio).toHaveBeenCalledTimes(1);
      expect(mockExtractEntryFromTranscript).toHaveBeenCalledWith({
        shopId: 'shop-1',
        transcript: 'चावल दो किलो नकद',
      });
    });

    expect(await screen.findByText(/चावल दो किलो नकद/i)).toBeInTheDocument();
    expect(await screen.findByText('Chawal')).toBeInTheDocument();
    expect(screen.getByText('₹96')).toBeInTheDocument();
    expect(onTranscribed).toHaveBeenCalledTimes(1);
    expect(onExtracted).toHaveBeenCalledWith(
      expect.objectContaining({ intent: 'sale', amount: 96 }),
    );
  });

  it('shows clear permission error if microphone access is denied', async () => {
    const user = userEvent.setup();
    const denied = new Error('Permission denied');
    denied.name = 'NotAllowedError';
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: vi.fn().mockRejectedValueOnce(denied),
      },
    });

    render(<VoiceRecordButton shopId="shop-1" isOnline={true} />);

    await user.click(screen.getByRole('button', { name: /बोलने के लिए माइक दबाएं/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/माइक की अनुमति दें/i);
  });

  it('shows clear API key notice and manual transcript fallback after recording when key is missing', async () => {
    const user = userEvent.setup();
    const onExtracted = vi.fn();

    mockTranscribeShopAudio.mockRejectedValueOnce(
      new EdgeFunctionCallError(
        'OPENAI_API_KEY सर्वर पर सेट नहीं है — कृपया Supabase Edge Function Secrets में जोड़ें।',
        'missing_api_key',
        'OPENAI_API_KEY',
      ),
    );

    mockExtractEntryFromTranscript.mockResolvedValueOnce({
      model: 'claude-sonnet-4-20250514',
      extraction: {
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
      },
    });

    render(
      <VoiceRecordButton
        shopId="shop-1"
        isOnline={true}
        onExtracted={onExtracted}
      />,
    );

    await user.click(screen.getByRole('button', { name: /बोलने के लिए माइक दबाएं/i }));
    await act(async () => {
      await user.click(screen.getByRole('button', { name: /रिकॉर्डिंग रोकें/i }));
    });

    expect(await screen.findByRole('alert')).toHaveTextContent(
      /OPENAI_API_KEY सर्वर पर सेट नहीं है/i,
    );
    expect(
      screen.getByText(/npx supabase secrets set OPENAI_API_KEY/i),
    ).toBeInTheDocument();

    // Use manual transcript fallback sample phrase
    await user.click(
      screen.getByRole('button', { name: /रमेश को 2 किलो चावल उधार दिया/i }),
    );
    await user.click(screen.getByRole('button', { name: /समझें \(Extract\)/i }));

    await waitFor(() => {
      expect(mockExtractEntryFromTranscript).toHaveBeenCalledWith({
        shopId: 'shop-1',
        transcript: 'रमेश को 2 किलो चावल उधार दिया',
      });
      expect(onExtracted).toHaveBeenCalledWith(
        expect.objectContaining({ intent: 'sale', amount: 96 }),
      );
    });
  });
});
