import { getSupabaseClient } from '../../lib/supabase';
import type { Customer, Item } from '../../types/database';
import { buildVoiceAudioPath } from '../auth/authService';
import { saveLocalRushAudio } from '../rush/rushAudioStore';
import { processRushEntryInBackground } from '../rush/rushService';
import { getExtensionForMimeType } from '../voice/useAudioRecorder';
import {
  listOfflineQueue,
  removeOfflineQueueEntry,
  updateOfflineQueueEntry,
} from './offlineQueueStore';

export interface OfflineSyncResult {
  syncedCount: number;
  failedCount: number;
}

export async function syncOfflineAudioQueue(input: {
  shopId: string;
  items: Item[];
  customers: Customer[];
}): Promise<OfflineSyncResult> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { syncedCount: 0, failedCount: 0 };
  }

  const queued = await listOfflineQueue(input.shopId);
  if (queued.length === 0) {
    return { syncedCount: 0, failedCount: 0 };
  }

  const supabase = getSupabaseClient();
  let syncedCount = 0;
  let failedCount = 0;

  for (const entry of queued) {
    try {
      await updateOfflineQueueEntry(entry.id, {
        status: 'syncing',
        lastError: null,
      });

      const ext = getExtensionForMimeType(entry.mimeType);
      const fileName = `offline-${Date.now()}-${entry.id.slice(0, 8)}.${ext}`;
      const audioPath = buildVoiceAudioPath(input.shopId, fileName);

      // Insert into staging_entries as pending (never modifies stock or balances directly)
      const { data: stagingRow, error: insertError } = await supabase
        .from('staging_entries')
        .insert({
          shop_id: input.shopId,
          mode: 'rush',
          audio_path: audioPath,
          recorded_at: entry.recordedAt,
          transcript: null,
          parsed_json: null,
          confidence: null,
          flags: ['offline_synced', 'processing'],
          status: 'pending',
        })
        .select('id')
        .single();

      if (insertError || !stagingRow) {
        throw new Error(insertError?.message ?? 'Staging insert failed');
      }

      const stagingId = (stagingRow as { id: string }).id;

      await saveLocalRushAudio({
        id: stagingId,
        shopId: input.shopId,
        blob: entry.audioBlob,
        mimeType: entry.mimeType,
        recordedAt: entry.recordedAt,
      });

      await processRushEntryInBackground({
        shopId: input.shopId,
        stagingId,
        audioBlob: entry.audioBlob,
        mimeType: entry.mimeType,
        audioPath,
        items: input.items,
        customers: input.customers,
      });

      await removeOfflineQueueEntry(entry.id);
      syncedCount += 1;
    } catch (err) {
      failedCount += 1;
      await updateOfflineQueueEntry(entry.id, {
        status: 'failed',
        lastError: err instanceof Error ? err.message : 'Sync failed',
      });
    }
  }

  return { syncedCount, failedCount };
}
