import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RushModePanel } from './RushModePanel';

const mockCaptureRushEntry = vi.fn();

vi.mock('./rushService', () => ({
  captureRushEntry: (...args: unknown[]) => mockCaptureRushEntry(...args),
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
      data: new Blob(['rush-audio'], { type: 'audio/webm' }),
    } as BlobEvent);
    this.onstop?.();
  }
}

describe('RushModePanel', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal('MediaRecorder', MockMediaRecorder);
    Object.defineProperty(globalThis.URL, 'createObjectURL', {
      configurable: true,
      value: vi.fn(() => 'blob:mock-rush'),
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

  it('captures raw audio on hold-speak-release without readback and toggles off to review queue', async () => {
    const user = userEvent.setup();
    const onEntryCaptured = vi.fn();
    const onFinishRush = vi.fn();
    mockCaptureRushEntry.mockResolvedValueOnce({ id: 'stg-r1' });

    render(
      <RushModePanel
        shopId="shop-1"
        items={[]}
        customers={[]}
        pendingCount={9}
        onEntryCaptured={onEntryCaptured}
        onFinishRush={onFinishRush}
      />,
    );

    expect(screen.getByText(/9 pending/i)).toBeInTheDocument();

    const giantMic = screen.getByRole('button', {
      name: /दबाकर बोलें और छोड़ें/i,
    });

    await act(async () => {
      fireEvent.pointerDown(giantMic);
    });

    await waitFor(() => {
      expect(screen.getByText(/बोलें\.\.\./i)).toBeInTheDocument();
    });

    await act(async () => {
      fireEvent.pointerUp(giantMic);
    });

    await waitFor(() => {
      expect(mockCaptureRushEntry).toHaveBeenCalledTimes(1);
      expect(onEntryCaptured).toHaveBeenCalledTimes(1);
    });

    await user.click(
      screen.getByRole('button', { name: /भीड़ मोड बंद करें/i }),
    );
    expect(onFinishRush).toHaveBeenCalledTimes(1);
  });
});
