import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearMemoryOfflineQueueForTests,
  enqueueOfflineAudio,
  listOfflineQueue,
} from './offlineQueueStore';
import { syncOfflineAudioQueue } from './offlineSyncService';

const mockStagingSingle = vi.fn();
const mockProcessRush = vi.fn();
const mockSaveLocalRush = vi.fn();

vi.mock('../../lib/supabase', () => ({
  getSupabaseClient: () => ({
    from: () => ({
      insert: () => ({
        select: () => ({
          single: mockStagingSingle,
        }),
      }),
    }),
  }),
}));

vi.mock('../rush/rushService', () => ({
  processRushEntryInBackground: (...args: unknown[]) => mockProcessRush(...args),
}));

vi.mock('../rush/rushAudioStore', () => ({
  saveLocalRushAudio: (...args: unknown[]) => mockSaveLocalRush(...args),
}));

describe('offlineQueueStore and offlineSyncService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearMemoryOfflineQueueForTests();
    Object.defineProperty(navigator, 'onLine', {
      configurable: true,
      value: true,
    });
  });

  it('enqueues offline audio and syncs into pending staging_entries when online', async () => {
    await enqueueOfflineAudio({
      shopId: 'shop-1',
      mode: 'rush',
      audioBlob: new Blob(['offline-clip'], { type: 'audio/webm' }),
      mimeType: 'audio/webm',
    });

    expect(await listOfflineQueue('shop-1')).toHaveLength(1);

    mockStagingSingle.mockResolvedValueOnce({
      data: { id: 'stg-offline-1' },
      error: null,
    });
    mockSaveLocalRush.mockResolvedValueOnce(undefined);
    mockProcessRush.mockResolvedValueOnce({ id: 'stg-offline-1' });

    const res = await syncOfflineAudioQueue({
      shopId: 'shop-1',
      items: [],
      customers: [],
    });

    expect(res.syncedCount).toBe(1);
    expect(res.failedCount).toBe(0);
    expect(mockProcessRush).toHaveBeenCalledWith(
      expect.objectContaining({
        shopId: 'shop-1',
        stagingId: 'stg-offline-1',
      }),
    );
    expect(await listOfflineQueue('shop-1')).toHaveLength(0);
  });

  it('keeps failed entries in the queue for retry', async () => {
    await enqueueOfflineAudio({
      shopId: 'shop-1',
      mode: 'normal',
      audioBlob: new Blob(['offline-clip'], { type: 'audio/webm' }),
      mimeType: 'audio/webm',
    });

    mockStagingSingle.mockResolvedValueOnce({
      data: null,
      error: { message: 'Temporary network error' },
    });

    const res = await syncOfflineAudioQueue({
      shopId: 'shop-1',
      items: [],
      customers: [],
    });

    expect(res.syncedCount).toBe(0);
    expect(res.failedCount).toBe(1);

    const remaining = await listOfflineQueue('shop-1');
    expect(remaining).toHaveLength(1);
    expect(remaining[0].status).toBe('failed');
    expect(remaining[0].lastError).toContain('Temporary network error');
  });
});
